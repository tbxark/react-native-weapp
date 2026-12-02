import { currentRoute, encodeRouteSegment, pendingParamsStore } from './page.js';

function setParam(params, key, value) {
  Object.defineProperty(params, key, { value, enumerable: true, configurable: true, writable: true });
}

export function matchRoute(routes, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  const sorted = [...routes].sort((a, b) => {
    const rank = (segment, afterRest) => segment == null ? (afterRest ? 3 : -1) : segment.type === 'static' ? 0 : segment.type === 'param' ? 1 : 2;
    let afterRest = false;
    for (let index = 0; index < Math.max(a.segments.length, b.segments.length); index += 1) {
      const difference = rank(a.segments[index], afterRest) - rank(b.segments[index], afterRest);
      if (difference) return difference;
      if (a.segments[index]?.type === 'rest') afterRest = true;
    }
    return 0;
  });
  for (const route of sorted) {
    const restIndex = route.segments.findIndex((segment) => segment.type === 'rest');
    // More than one catch-all has no unique division of path segments.
    if (restIndex >= 0 && route.segments.slice(restIndex + 1).some((segment) => segment.type === 'rest')) continue;
    if (restIndex < 0 ? route.segments.length !== parts.length : parts.length < route.segments.length - 1) continue;
    const params = {};
    let matched = true;
    let index = 0;
    for (let segmentIndex = 0; segmentIndex < route.segments.length; segmentIndex += 1) {
      const segment = route.segments[segmentIndex];
      if (segment.type === 'rest') {
        const end = parts.length - (route.segments.length - segmentIndex - 1);
        setParam(params, segment.name, parts.slice(index, end));
        index = end;
        continue;
      }
      const part = parts[index];
      if (part == null) { matched = false; break; }
      if (segment.type === 'static' && segment.value !== part) { matched = false; break; }
      if (segment.type === 'param') setParam(params, segment.name, part);
      index += 1;
    }
    if (matched && index === parts.length) return { route, params };
  }
  return null;
}

let manifest = { routes: [], notFound: null, tabs: [] };

export function setManifest(next) {
  manifest = next ?? { routes: [], notFound: null, tabs: [] };
}

export function getManifest() {
  return manifest;
}

export const pendingParams = pendingParamsStore;

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizePath(pathname, currentPathname = '/') {
  let path = pathname.split('#')[0] ?? '';
  const queryIndex = path.indexOf('?');
  if (queryIndex >= 0) path = path.slice(0, queryIndex);
  if (!path) return '/';
  if (!path.startsWith('/')) {
    const base = (currentPathname ?? '/').replace(/\/[^/]*$/, '');
    const stack = base.split('/').filter(Boolean);
    for (const part of path.split('/')) {
      if (part === '.' || part === '') continue;
      if (part === '..') stack.pop();
      else stack.push(part);
    }
    path = `/${stack.join('/')}`;
  }
  path = path.split('/').filter((part) => !/^\(.*\)$/.test(part)).join('/');
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/+/g, '/');
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path || '/';
}

function restParts(value) {
  return Array.isArray(value) ? value.map(String) : String(value ?? '').split('/');
}

function splitHref(href, currentPathname) {
  const objectHref = typeof href === 'object' && href !== null;
  const params = objectHref ? { ...(href.params ?? {}) } : {};
  const pathname = objectHref ? (href.pathname ?? '') : String(href ?? '');
  const hashless = pathname.split('#')[0];
  const queryIndex = hashless.indexOf('?');
  let rawPath = queryIndex >= 0 ? hashless.slice(0, queryIndex) : hashless;
  const queryString = queryIndex >= 0 ? hashless.slice(queryIndex + 1) : '';
  let templatePath;
  if (objectHref) {
    const template = normalizePath(rawPath, currentPathname);
    let substituted = false;
    rawPath = rawPath.split('/').map((part) => {
      const dynamic = part.match(/^\[(\.\.\.)?(.+)\]$/);
      if (!dynamic || !Object.prototype.hasOwnProperty.call(params, dynamic[2]) || params[dynamic[2]] == null) return part;
      const value = params[dynamic[2]];
      delete params[dynamic[2]];
      substituted = true;
      return dynamic[1]
        ? restParts(value).map(encodeRouteSegment).join('/')
        : encodeRouteSegment(Array.isArray(value) ? value.map(String).join('/') : value);
    }).join('/');
    if (substituted) templatePath = template;
  }
  for (const pair of queryString.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = eq >= 0 ? pair.slice(0, eq) : pair;
    const value = eq >= 0 ? pair.slice(eq + 1) : '';
    setParam(params, decode(key), decode(value));
  }
  const path = normalizePath(rawPath, currentPathname);
  return { path, params, templatePath };
}

function routePathname(route, params) {
  let pathname = route.pattern;
  for (const segment of route.segments ?? []) {
    const value = Object.prototype.hasOwnProperty.call(params, segment.name) ? params[segment.name] : undefined;
    if (segment.type === 'param') pathname = pathname.replace(`[${segment.name}]`, encodeRouteSegment(Array.isArray(value) ? value.join('/') : (value ?? '')));
    if (segment.type === 'rest') {
      const placeholder = `[...${segment.name}]`;
      const text = restParts(value).map(encodeRouteSegment).join('/');
      pathname = !text && pathname.includes(`${placeholder}/`)
        ? pathname.replace(`${placeholder}/`, '')
        : pathname.replace(placeholder, text);
    }
  }
  return pathname;
}

export function resolveHref(href, currentPathname = '/', manifestOverride) {
  const routes = (manifestOverride ?? manifest).routes ?? [];
  const { path, params: input, templatePath } = splitHref(href, currentPathname);
  // An explicit object template identifies the route even when a parameter
  // happens to have the same text as a static route.
  const template = routes.find((route) => route.pattern === templatePath);
  const match = (template && matchRoute([template], path)) || matchRoute(routes, path);
  if (!match) return { notFound: true, pathname: path };
  const params = {};
  const restParams = {};
  for (const [key, value] of Object.entries(match.params)) {
    if (Array.isArray(value)) {
      setParam(restParams, key, value.map((part) => decode(part)));
      setParam(params, key, restParams[key].join('/'));
    } else {
      setParam(params, key, decode(String(value)));
    }
  }
  for (const [key, value] of Object.entries(input)) {
    if (Object.prototype.hasOwnProperty.call(params, key)) continue;
    setParam(params, key, Array.isArray(value) ? value.map(String) : String(value));
  }
  const pathname = match.route.notFound ? path : routePathname(match.route, { ...params, ...restParams });
  return { page: match.route.page, params, pathname, route: match.route, restParams };
}

export function buildQuery(params, restNames = []) {
  const pairs = [];
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value == null) continue;
    const text = restNames.includes(key)
      ? restParts(value).map(encodeURIComponent).join('/')
      : encodeURIComponent(Array.isArray(value) ? value.join('/') : String(value));
    pairs.push(`${encodeURIComponent(key)}=${text}`);
  }
  return pairs.length ? `?${pairs.join('&')}` : '';
}

export function buildWeappUrl(resolved) {
  const restNames = (resolved.route?.segments ?? []).filter((segment) => segment.type === 'rest').map((segment) => segment.name);
  return `/${resolved.page}${buildQuery({ ...resolved.params, ...resolved.restParams }, restNames)}`;
}

function wxApi() {
  return typeof wx === 'undefined' ? null : wx;
}

function currentPathname() {
  const entry = currentRoute.entry;
  if (entry?.route && !entry.route.notFound) return routePathname(entry.route, entry.params ?? {});
  return entry?.pathname ?? '/';
}

function queryKey(route, params, restParams = {}) {
  const restNames = new Set((route?.segments ?? []).filter((segment) => segment.type === 'rest').map((segment) => segment.name));
  return JSON.stringify(Object.entries({ ...params, ...restParams })
    .filter(([, value]) => value != null)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => {
      if (restNames.has(key)) {
        const parts = restParts(value);
        return [key, parts.length ? parts : ['']];
      }
      return [key, Array.isArray(value) ? value.join('/') : String(value)];
    }));
}

function pageName(page) {
  return (page?.route ?? page?.__route__ ?? '').replace(/^\//, '');
}

function targetIndex(stack, resolved) {
  const target = queryKey(resolved.route, resolved.params, resolved.restParams);
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const page = stack[index];
    if (pageName(page) !== resolved.page) continue;
    // options is only the initial query and can be absent or stale after
    // setParams. The registered context belongs to this exact page instance.
    const entry = currentRoute.pages.get(page);
    if (entry?.route?.page === resolved.page && queryKey(entry.route, entry.params) === target) return index;
  }
  return -1;
}

function pages() {
  try {
    return typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  } catch {
    return [];
  }
}

function webHash(url) {
  const queryIndex = url.indexOf('?');
  if (queryIndex < 0) return `#${url}`;
  // The web runtime's URLSearchParams decodes once before the route screen
  // decodes query values, unlike WeChat's encoded onLoad options.
  const query = url.slice(queryIndex + 1).split('&').map((pair) => {
    const index = pair.indexOf('=');
    return index < 0 ? pair : `${pair.slice(0, index + 1)}${pair.slice(index + 1).replace(/%/g, '%25')}`;
  }).join('&');
  return `#${url.slice(0, queryIndex + 1)}${query}`;
}

function webNavigate(url, mode) {
  if (typeof location === 'undefined') return;
  const hash = webHash(url);
  if (mode === 'replace') location.replace(hash);
  else location.hash = hash;
}

function failure(error) {
  if (error) console.error(`[react-native-weapp] navigation failed: ${error?.errMsg ?? error?.message ?? error}`);
}

function tabTarget(page) {
  return (manifest.tabs ?? []).includes(page);
}

function switchToTab(w, resolved) {
  // The unique params object is also this request's identity. A delayed failure
  // must not delete a newer request or parameters already consumed by a page.
  const request = { ...resolved.params, ...resolved.restParams };
  pendingParams[resolved.page] = request;
  const clearRequest = () => {
    if (pendingParams[resolved.page] === request) delete pendingParams[resolved.page];
  };
  try {
    w.switchTab({ url: `/${resolved.page}`, fail: (error) => { clearRequest(); failure(error); } });
  } catch (error) {
    clearRequest();
    throw error;
  }
}

function goTo(href, mode) {
  const resolved = resolveHref(href, currentPathname());
  if (resolved.notFound) {
    const fallback = manifest.notFound;
    if (!fallback) {
      console.error(`[react-native-weapp] No route matches ${resolved.pathname}`);
      return;
    }
    resolved.page = fallback;
    resolved.params = { __path: resolved.pathname };
  }
  const w = wxApi();
  const url = buildWeappUrl(resolved);
  if (!w) {
    webNavigate(url, mode === 'replace' ? 'replace' : 'push');
    return;
  }
  if (tabTarget(resolved.page)) {
    switchToTab(w, resolved);
    return;
  }
  if (mode === 'replace') {
    w.redirectTo({ url, fail: failure });
    return;
  }
  if ((pages().length ?? 0) >= 10) {
    w.redirectTo({ url, fail: failure });
    return;
  }
  w.navigateTo({ url, fail: failure });
}

function navigateToTabOrReset(resolved) {
  const w = wxApi();
  if (!w) {
    webNavigate(buildWeappUrl(resolved), 'push');
    return;
  }
  if (tabTarget(resolved.page)) {
    switchToTab(w, resolved);
    return;
  }
  w.reLaunch({ url: buildWeappUrl(resolved), fail: failure });
}

export const navigation = {
  push(href) {
    goTo(href, 'push');
  },
  replace(href) {
    goTo(href, 'replace');
  },
  navigate(href) {
    const resolved = resolveHref(href, currentPathname());
    if (resolved.notFound) {
      goTo(href, 'push');
      return;
    }
    const w = wxApi();
    if (w) {
      const stack = pages();
      const index = targetIndex(stack, resolved);
      if (index >= 0) {
        if (index < stack.length - 1) w.navigateBack({ delta: stack.length - 1 - index, fail: failure });
        return;
      }
      if (stack.length && pageName(stack[stack.length - 1]) === resolved.page) {
        // The current page has the same template but not the same target.
        goTo(href, 'replace');
        return;
      }
    }
    if (resolved.route?.segments?.length && typeof href === 'string' && !href.includes('?') && tabTarget(resolved.page)) {
      goTo(href, 'push');
      return;
    }
    goTo(href, 'push');
  },
  back() {
    const w = wxApi();
    if (!w) {
      if (typeof history !== 'undefined') history.back();
      return;
    }
    if (this.canGoBack()) w.navigateBack({ delta: 1, fail: failure });
  },
  canGoBack() {
    const w = wxApi();
    if (!w) return typeof history !== 'undefined' && history.length > 1;
    return pages().length > 1;
  },
  dismiss(count = 1) {
    const w = wxApi();
    if (!w) {
      if (typeof history !== 'undefined') history.back();
      return;
    }
    const depth = pages().length - 1;
    if (depth > 0) w.navigateBack({ delta: Math.min(count, depth), fail: failure });
  },
  dismissAll() {
    const w = wxApi();
    if (!w) return;
    const depth = pages().length - 1;
    if (depth > 0) w.navigateBack({ delta: depth, fail: failure });
  },
  dismissTo(href) {
    const resolved = resolveHref(href, currentPathname());
    const w = wxApi();
    if (w && !resolved.notFound) {
      const stack = pages();
      const index = targetIndex(stack, resolved);
      if (index >= 0) {
        if (index < stack.length - 1) w.navigateBack({ delta: stack.length - 1 - index, fail: failure });
        return;
      }
    }
    goTo(href, 'replace');
  },
  setParams(params) {
    currentRoute.entry?.setParams?.(params);
  },
  prefetch() {},
  reload() {},
  navigateToTabOrReset,
};
