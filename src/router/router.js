import { currentRoute, pendingParamsStore } from './page.js';

export function matchRoute(routes, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  const sorted = [...routes].sort((a, b) => {
    const rank = (route) => route.segments.some((segment) => segment.type === 'rest') ? 2 : route.segments.some((segment) => segment.type === 'param') ? 1 : 0;
    return rank(a) - rank(b);
  });
  for (const route of sorted) {
    if (route.segments.length !== parts.length && !route.segments.some((segment) => segment.type === 'rest')) continue;
    const params = {};
    let matched = true;
    let index = 0;
    for (const segment of route.segments) {
      if (segment.type === 'rest') {
        params[segment.name] = parts.slice(index);
        index = parts.length;
        break;
      }
      const part = parts[index];
      if (part == null) { matched = false; break; }
      if (segment.type === 'static' && segment.value !== part) { matched = false; break; }
      if (segment.type === 'param') params[segment.name] = part;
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

function splitHref(href, currentPathname) {
  let params = {};
  let pathname;
  if (typeof href === 'object' && href !== null) {
    pathname = href.pathname ?? '';
    params = { ...(href.params ?? {}) };
    const segments = pathname.split('/');
    pathname = segments.map((part) => {
      const dynamic = part.match(/^\[(?:\.\.\.)?(.+)\]$/);
      if (dynamic && params[dynamic[1]] != null) {
        const value = params[dynamic[1]];
        delete params[dynamic[1]];
        return Array.isArray(value) ? value.map(String).join('/') : String(value);
      }
      return part;
    }).join('/');
  } else {
    pathname = String(href ?? '');
  }
  let queryString = '';
  const hashless = pathname.split('#')[0];
  const queryIndex = hashless.indexOf('?');
  let rawPath = hashless;
  if (queryIndex >= 0) {
    rawPath = hashless.slice(0, queryIndex);
    queryString = hashless.slice(queryIndex + 1);
  }
  for (const pair of queryString.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = eq >= 0 ? pair.slice(0, eq) : pair;
    const value = eq >= 0 ? pair.slice(eq + 1) : '';
    params[decode(key)] = decode(value);
  }
  const path = normalizePath(rawPath, currentPathname);
  return { path, params };
}

export function resolveHref(href, currentPathname = '/', manifestOverride) {
  const routes = (manifestOverride ?? manifest).routes ?? [];
  const { path, params: input } = splitHref(href, currentPathname);
  const match = matchRoute(routes, path);
  if (!match) return { notFound: true, pathname: path };
  const params = {};
  for (const [key, value] of Object.entries(match.params)) {
    params[key] = Array.isArray(value) ? value.join('/') : decode(String(value));
  }
  for (const [key, value] of Object.entries(input)) {
    if (key in params) continue;
    params[key] = Array.isArray(value) ? value.map(String) : String(value);
  }
  let concrete = match.route.pattern;
  for (const segment of match.route.segments ?? []) {
    const value = params[segment.name];
    if (segment.type === 'param') concrete = concrete.replace(`[${segment.name}]`, decode(String(value ?? '')));
    if (segment.type === 'rest') concrete = concrete.replace(`[...${segment.name}]`, Array.isArray(match.params[segment.name]) ? match.params[segment.name].map((item) => decode(String(item))).join('/') : decode(String(value ?? '')));
  }
  if (match.route.notFound) concrete = path;
  return { page: match.route.page, params, pathname: concrete, route: match.route };
}

export function buildQuery(params, restNames = []) {
  const pairs = [];
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value == null) continue;
    const text = Array.isArray(value) ? value.join('/') : String(value);
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(text)}`);
  }
  return pairs.length ? `?${pairs.join('&')}` : '';
}

export function buildWeappUrl(resolved) {
  return `/${resolved.page}${buildQuery(resolved.params)}`;
}

function wxApi() {
  return typeof wx === 'undefined' ? null : wx;
}

function currentPathname() {
  return currentRoute.entry?.pathname ?? '/';
}

function queryKey(params) {
  return Object.entries(params ?? {})
    .filter(([, value]) => value != null)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join('/') : String(value)}`)
    .join('&');
}

function isCurrentTarget(resolved) {
  const entry = currentRoute.entry;
  return Boolean(entry) && entry.pathname === resolved.pathname && queryKey(entry.params) === queryKey(resolved.params);
}

function pages() {
  try {
    return typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  } catch {
    return [];
  }
}

function webHash(url) {
  return `#${url}`;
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
    pendingParams[resolved.page] = resolved.params;
    w.switchTab({ url: `/${resolved.page}`, fail: failure });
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
    pendingParams[resolved.page] = resolved.params;
    w.switchTab({ url: `/${resolved.page}`, fail: failure });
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
      const index = stack.findIndex((page) => (page.route ?? page.__route__ ?? '').replace(/^\//, '') === resolved.page);
      if (index >= 0 && index < stack.length - 1) {
        w.navigateBack({ delta: stack.length - 1 - index, fail: failure });
        return;
      }
      if (index === stack.length - 1) {
        if (isCurrentTarget(resolved)) return;
        // Same page pattern with different params cannot be represented by
        // navigateBack. Replace the current page so the new query is applied.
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
      const index = stack.findIndex((page) => (page.route ?? '').replace(/^\//, '') === resolved.page);
      if (index >= 0) {
        w.navigateBack({ delta: stack.length - 1 - index, fail: failure });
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
