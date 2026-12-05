import { createElement, createContext, useContext, useEffect, useInsertionEffect, useMemo, useState } from 'react';
import { createPage } from '../runtime/page.js';

export const RouteContext = createContext<any>(null);
export const FocusContext = createContext<any>(null);
export const SlotContext = createContext<any>(null);

export function Slot() {
  const child = useContext(SlotContext);
  return child ?? null;
}

export function createFocusStore() {
  const listeners = new Set<any>();
  return {
    focused: true,
    subscribe(fn: any) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    set(value: any) {
      if (this.focused === value) return;
      this.focused = value;
      for (const fn of [...listeners]) fn(value);
    },
  };
}

export const currentRoute: any = { entry: null, pages: new Map() };

export function showRoute(page: any) {
  const entry = currentRoute.pages.get(page);
  if (entry) currentRoute.entry = entry;
}

export function hideRoute(page: any) {
  const entry = currentRoute.pages.get(page);
  if (entry && currentRoute.entry === entry) currentRoute.entry = null;
}

export const pendingParamsStore =
  typeof globalThis !== 'undefined' ? ((globalThis as any).__rnweappPendingParams ??= {}) : {};

function restSplit(value: any) {
  return typeof value === 'string' && value.includes('/') ? value.split('/') : value;
}

export function encodeRouteSegment(value: any) {
  // Dot and parenthesized segments otherwise have routing semantics.
  const text = String(value);
  if (text === '.' || text === '..') return text.replace(/\./g, '%2E');
  return encodeURIComponent(text).replace(/[()]/g, (character: any) => (character === '(' ? '%28' : '%29'));
}

// WeChat delivers page query values still percent-encoded (verified in DevTools:
// `?x=hello%20world` yields `options.x === "hello%20world"`), so decode them here.
function decode(value: any) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function decodeQuery(query: any, segments: any) {
  const merged: Record<string, any> = {};
  for (const [key, value] of Object.entries(query ?? {})) {
    if (typeof value !== 'string') {
      merged[key] = value;
      continue;
    }
    const rest = (segments ?? []).some((segment: any) => segment.type === 'rest' && segment.name === key);
    merged[key] = rest ? value.split('/').map(decode) : decode(value);
  }
  return merged;
}

export function createRouteScreen({ route, layouts = [], Screen }: any) {
  return function RouteRoot({ query = {}, focus, routePage }: any) {
    const [overrideState, setOverride] = useState<any>({ params: {}, focusToken: null });
    const { params: override, focusToken } = overrideState;
    const focusStore = useMemo(() => focus ?? createFocusStore(), [focus]);
    // Read the initial tab parameters without consuming them during render:
    // a render may be abandoned before it commits.
    const pending = useMemo(
      () => (Object.keys(query).length === 0 ? (pendingParamsStore[route.page] ?? null) : null),
      [],
    );
    const info = useMemo(() => {
      const merged = { ...decodeQuery(query, route.segments), ...(pending ?? {}) };
      for (const segment of route.segments ?? []) {
        if (segment.type === 'rest' && typeof merged[segment.name] === 'string') {
          merged[segment.name] = restSplit(merged[segment.name]);
        }
      }
      const params = { ...merged, ...override };
      let pathname = route.pattern;
      for (const segment of route.segments ?? []) {
        const raw = params[segment.name];
        const text = Array.isArray(raw) ? raw.join('/') : raw;
        if (segment.type === 'param') pathname = pathname.replace(`[${segment.name}]`, encodeRouteSegment(text ?? ''));
        if (segment.type === 'rest') {
          const placeholder = `[...${segment.name}]`;
          const value = (Array.isArray(raw) ? raw : String(text ?? '').split('/')).map(encodeRouteSegment).join('/');
          pathname =
            !value && pathname.includes(`${placeholder}/`)
              ? pathname.replace(`${placeholder}/`, '')
              : pathname.replace(placeholder, value);
        }
      }
      if (route.notFound) pathname = typeof params.__path === 'string' ? params.__path : '/+not-found';
      return { route, params, pathname, segments: route.name.split('/') };
    }, [query, override]);
    const contextValue = useMemo(
      () => ({
        ...info,
        setParams(next: any, nextFocusToken: any) {
          setOverride((previous: any) => ({
            params: { ...previous.params, ...next },
            focusToken: nextFocusToken ?? previous.focusToken,
          }));
        },
      }),
      [info],
    );
    // Register in the commit phase before descendant layout and passive effects.
    // This avoids publishing an uncommitted render or losing first-effect calls.
    useInsertionEffect(() => {
      if (pending && pendingParamsStore[route.page] === pending) delete pendingParamsStore[route.page];
      const entry = { ...contextValue, focus: focusStore };
      if (!routePage) {
        currentRoute.entry = entry;
        return () => {
          if (currentRoute.entry === entry) currentRoute.entry = null;
        };
      }
      currentRoute.pages.set(routePage, entry);
      if (routePage.weappVisible) currentRoute.entry = entry;
      return () => {
        if (currentRoute.pages.get(routePage) === entry) currentRoute.pages.delete(routePage);
        if (currentRoute.entry === entry) currentRoute.entry = null;
      };
    }, [contextValue, focusStore, routePage]);
    // Descendant passive effects have refreshed their subscriptions by the time
    // this effect runs. Only the render carrying the show token may release it.
    useEffect(() => {
      if (!focusToken || routePage?.weappPendingFocus !== focusToken) return;
      focusToken.ready = true;
      if (routePage.weappVisible) {
        delete routePage.weappPendingFocus;
        focusStore.set(true);
      }
    }, [focusToken, focusStore, routePage]);
    let child: any = createElement(Screen);
    for (let index = layouts.length - 1; index >= 0; index -= 1) {
      const Layout = layouts[index];
      child = createElement(SlotContext.Provider, { value: child }, createElement(Layout));
    }
    return createElement(
      RouteContext.Provider,
      { value: contextValue },
      createElement(FocusContext.Provider, { value: focusStore }, child),
    );
  };
}

export function createRoutePage(definition: any) {
  const RouteRoot = createRouteScreen(definition);
  const base = createPage(RouteRoot, {
    share: definition.share,
    ...(definition.initialRenderingCache ? { initialRenderingCache: definition.initialRenderingCache } : {}),
    ...(definition.suspendHiddenUpdates ? { suspendHiddenUpdates: true } : {}),
    extraProps(instance: any) {
      instance.weappFocusStore = createFocusStore();
      instance.weappVisible = true;
      return { focus: instance.weappFocusStore, routePage: instance };
    },
  });
  return {
    ...base,
    onShow(this: any) {
      this.weappVisible = true;
      base.onShow?.call(this);
      showRoute(this);
      const pending = pendingParamsStore[definition.route.page];
      const entry = currentRoute.pages.get(this);
      if (pending && entry) {
        delete pendingParamsStore[definition.route.page];
        const token = { ready: false };
        this.weappPendingFocus = token;
        entry.setParams(pending, token);
      }
      const token = this.weappPendingFocus;
      if (!token || token.ready) {
        delete this.weappPendingFocus;
        this.weappFocusStore?.set(true);
      }
    },
    onHide(this: any) {
      this.weappVisible = false;
      base.onHide?.call(this);
      hideRoute(this);
      this.weappFocusStore?.set(false);
    },
    onUnload(this: any) {
      this.weappVisible = false;
      delete this.weappPendingFocus;
      hideRoute(this);
      base.onUnload?.call(this);
    },
  };
}
