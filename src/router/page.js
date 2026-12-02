import { createElement, createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createPage } from '../page.js';

export const RouteContext = createContext(null);
export const FocusContext = createContext(null);
export const SlotContext = createContext(null);

export function Slot() {
  const child = useContext(SlotContext);
  return child ?? null;
}

export function createFocusStore() {
  const listeners = new Set();
  return {
    focused: true,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    set(value) {
      if (this.focused === value) return;
      this.focused = value;
      for (const fn of [...listeners]) fn(value);
    },
  };
}

export const currentRoute = { entry: null, pages: new Map() };

export function showRoute(page) {
  const entry = currentRoute.pages.get(page);
  if (entry) currentRoute.entry = entry;
}

export function hideRoute(page) {
  const entry = currentRoute.pages.get(page);
  if (entry && currentRoute.entry === entry) currentRoute.entry = null;
}

export const pendingParamsStore = typeof globalThis !== 'undefined' ? (globalThis.__rnweappPendingParams ??= {}) : {};

function restSplit(value) {
  return typeof value === 'string' && value.includes('/') ? value.split('/') : value;
}

export function encodeRouteSegment(value) {
  // Dot and parenthesized segments otherwise have routing semantics.
  const text = String(value);
  if (text === '.' || text === '..') return text.replace(/\./g, '%2E');
  return encodeURIComponent(text).replace(/[()]/g, (character) => character === '(' ? '%28' : '%29');
}

// WeChat delivers page query values still percent-encoded (verified in DevTools:
// `?x=hello%20world` yields `options.x === "hello%20world"`), so decode them here.
function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function decodeQuery(query, segments) {
  const merged = {};
  for (const [key, value] of Object.entries(query ?? {})) {
    if (typeof value !== 'string') {
      merged[key] = value;
      continue;
    }
    const rest = (segments ?? []).some((segment) => segment.type === 'rest' && segment.name === key);
    merged[key] = rest ? value.split('/').map(decode) : decode(value);
  }
  return merged;
}

export function createRouteScreen({ route, layouts = [], Screen }) {
  return function RouteRoot({ query = {}, focus, routePage }) {
    const [override, setOverride] = useState({});
    const focusStore = useMemo(() => focus ?? createFocusStore(), [focus]);
    const pending = useMemo(() => {
      try {
        // eslint-disable-next-line global-require
        const store = pendingParamsStore;
        if (store && (!query || !Object.keys(query).length) && store[route.page]) {
          const value = store[route.page];
          delete store[route.page];
          return value;
        }
      } catch {}
      return null;
    }, []);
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
        if (segment.type === 'rest') pathname = pathname.replace(`[...${segment.name}]`, (Array.isArray(raw) ? raw : String(text ?? '').split('/')).map(encodeRouteSegment).join('/'));
      }
      if (route.notFound) pathname = typeof params.__path === 'string' ? params.__path : '/+not-found';
      return { route, params, pathname, segments: route.name.split('/') };
    }, [query, override]);
    const contextValue = useMemo(() => ({
      ...info,
      setParams(next) {
        setOverride((previous) => ({ ...previous, ...next }));
      },
    }), [info]);
    useEffect(() => {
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
    let child = createElement(Screen);
    for (let index = layouts.length - 1; index >= 0; index -= 1) {
      const Layout = layouts[index];
      child = createElement(SlotContext.Provider, { value: child }, createElement(Layout));
    }
    return createElement(RouteContext.Provider, { value: contextValue },
      createElement(FocusContext.Provider, { value: focusStore }, child));
  };
}

export function createRoutePage(definition) {
  const RouteRoot = createRouteScreen(definition);
  const base = createPage(RouteRoot, {
    extraProps(instance) {
      instance.weappFocusStore = createFocusStore();
      instance.weappVisible = true;
      return { focus: instance.weappFocusStore, routePage: instance };
    },
  });
  return {
    ...base,
    onShow() {
      this.weappVisible = true;
      showRoute(this);
      const pending = pendingParamsStore[definition.route.page];
      const entry = currentRoute.pages.get(this);
      if (pending && entry) {
        delete pendingParamsStore[definition.route.page];
        entry.setParams(pending);
      }
      this.weappFocusStore?.set(true);
    },
    onHide() {
      this.weappVisible = false;
      hideRoute(this);
      this.weappFocusStore?.set(false);
    },
    onUnload() {
      this.weappVisible = false;
      hideRoute(this);
      base.onUnload?.call(this);
    },
  };
}
