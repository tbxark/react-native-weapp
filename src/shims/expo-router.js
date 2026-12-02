import { createElement, useContext, useEffect, useMemo, useState, cloneElement, Children, isValidElement } from 'react';
import 'react-native-weapp:router-manifest';
import { navigation, resolveHref, getManifest } from '../router/router.js';
import { RouteContext, FocusContext, Slot, currentRoute } from '../router/page.js';
import { Text, View, Pressable } from '../primitives.js';
import { useSafeAreaInsets } from './safe-area-context.js';
import * as SplashScreenModule from './expo-splash-screen.js';

export { Slot };
export const router = navigation;
export const SplashScreen = SplashScreenModule;

export function useRouter() {
  return navigation;
}

export function useLocalSearchParams() {
  return useContext(RouteContext)?.params ?? {};
}

export function useGlobalSearchParams() {
  return useContext(RouteContext)?.params ?? {};
}

export function usePathname() {
  return useContext(RouteContext)?.pathname ?? '/';
}

export function useSegments() {
  return useContext(RouteContext)?.segments ?? [];
}

export function useRootNavigationState() {
  const context = useContext(RouteContext);
  return { key: 'root', routes: [{ name: context?.route?.name }], index: 0 };
}

export function useNavigationContainerRef() {
  return useMemo(() => ({ isReady: () => true, current: navigation }), []);
}

export function useIsFocused() {
  const focus = useContext(FocusContext);
  const [focused, setFocused] = useState(focus ? focus.focused : true);
  useEffect(() => {
    if (!focus) return undefined;
    setFocused(focus.focused);
    return focus.subscribe(setFocused);
  }, [focus]);
  return focused;
}

export function useFocusEffect(effect) {
  const focus = useContext(FocusContext);
  useEffect(() => {
    let cleanup;
    const run = () => {
      if (!cleanup) cleanup = effect() ?? undefined;
    };
    const stop = () => {
      if (typeof cleanup === 'function') cleanup();
      cleanup = undefined;
    };
    if (!focus) {
      run();
      return stop;
    }
    if (focus.focused) run();
    const unsubscribe = focus.subscribe((value) => {
      if (value) run();
      else stop();
    });
    return () => {
      unsubscribe();
      stop();
    };
  }, [focus, effect]);
}

function applyTitle(title) {
  if (typeof title !== 'string') return;
  if (typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
    wx.setNavigationBarTitle({ title, fail() {} });
  } else if (typeof document !== 'undefined') {
    document.title = title;
  }
}

export function useNavigation() {
  const context = useContext(RouteContext);
  const focus = useContext(FocusContext);
  return useMemo(() => ({
    navigate(name, params) {
      const href = typeof name === 'string' && params && typeof params === 'object'
        ? { pathname: name, params }
        : name;
      navigation.navigate(href);
    },
    push: (href) => navigation.push(href),
    replace: (href) => navigation.replace(href),
    goBack: () => navigation.back(),
    canGoBack: () => navigation.canGoBack(),
    setOptions(options = {}) {
      applyTitle(typeof options.headerTitle === 'string' ? options.headerTitle : options.title);
    },
    addListener(type, callback) {
      if ((type === 'focus' || type === 'blur') && focus) {
        return focus.subscribe((value) => {
          if ((type === 'focus') === value) callback({ type });
        });
      }
      return () => {};
    },
    isFocused: () => (focus ? focus.focused : true),
    getParent: () => undefined,
    dispatch() {},
    getState: () => ({ routes: [{ name: context?.route?.name }], index: 0 }),
    setParams: (params) => navigation.setParams(params),
  }), [focus, context]);
}

export function Link({ href, replace, push, asChild, style, children, onPress, ...rest }) {
  const press = (event) => {
    onPress?.(event);
    if (event?.defaultPrevented || (typeof event?.isDefaultPrevented === 'function' && event.isDefaultPrevented())) return;
    if (replace) navigation.replace(href);
    else if (push) navigation.push(href);
    else navigation.navigate(href);
  };
  if (asChild) {
    const child = Children.only(children);
    if (isValidElement(child)) {
      return cloneElement(child, { onPress: (event) => { child.props?.onPress?.(event); press(event); } });
    }
  }
  return createElement(Text, { ...rest, style, onPress: press }, children);
}

export function Redirect({ href }) {
  useEffect(() => {
    navigation.replace(href);
  }, []);
  return null;
}

function collectScreens(children) {
  const entries = [];
  const visit = (child) => {
    if (!isValidElement(child)) return;
    if (child.type?.isRouterScreen) {
      entries.push(child.props);
      return;
    }
    if (child.props?.children) Children.forEach(child.props.children, visit);
  };
  Children.forEach(children, visit);
  return entries;
}

function matchScreenOptions(entries, name, screenOptions) {
  const group = name?.split('/')?.[0];
  const found = entries.find((entry) => entry.name === name)
    ?? (group && /^\(.*\)$/.test(group) ? entries.find((entry) => entry.name === group) : undefined);
  return { ...(screenOptions ?? {}), ...(found?.options ?? {}) };
}

export function Stack({ screenOptions, children }) {
  const context = useContext(RouteContext);
  const entries = collectScreens(children);
  const options = matchScreenOptions(entries, context?.route?.name, screenOptions);
  useEffect(() => {
    const title = typeof options.headerTitle === 'string' ? options.headerTitle : options.title;
    if (typeof title === 'string') applyTitle(title);
  }, [options.headerTitle, options.title]);
  const sceneStyle = options.sceneStyle ?? options.contentStyle;
  return createElement(View, { style: [{ flex: 1 }, sceneStyle] }, createElement(Slot));
}

Stack.Screen = function StackScreen(props) {
  const context = useContext(RouteContext);
  useEffect(() => {
    if (!props.name && props.options) {
      const title = typeof props.options.headerTitle === 'string' ? props.options.headerTitle : props.options.title;
      if (typeof title === 'string') applyTitle(title);
    }
  }, [props.name, props.options]);
  return null;
};

function TabsScreenMarker() {
  return null;
}

function zeroInsets() {
  return { top: 0, bottom: 0, left: 0, right: 0 };
}

function DefaultTabBar({ state, descriptors, navigation: nav, screenOptions }) {
  return createElement(View, {
    style: [{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#ddd' }, screenOptions?.tabBarStyle],
  }, state.routes.map((route, index) => {
    const focused = state.index === index;
    const options = descriptors[route.key]?.options ?? {};
    const color = focused ? (screenOptions?.tabBarActiveTintColor ?? '#111') : (screenOptions?.tabBarInactiveTintColor ?? '#888');
    const label = options.tabBarLabel ?? options.title ?? route.name;
    return createElement(Pressable, {
      key: route.key,
      style: { flex: 1, alignItems: 'center', paddingVertical: 8 },
      onPress: () => nav.navigate(route.name),
    },
      options.tabBarIcon ? options.tabBarIcon({ focused, color, size: 24 }) : null,
      createElement(Text, { style: { color, fontWeight: focused ? 'bold' : 'normal', fontSize: 12 } }, typeof label === 'string' ? label : route.name));
  }));
}

export function Tabs({ screenOptions = {}, tabBar, children }) {
  const context = useContext(RouteContext);
  const manifest = getManifest();
  const insets = (() => {
    try {
      return useSafeAreaInsets() ?? zeroInsets();
    } catch {
      return zeroInsets();
    }
  })();
  const entries = collectScreens(children).filter((entry) => entry.name);
  const routeName = context?.route?.name ?? '';
  const prefix = routeName.includes('/') ? routeName.split('/').slice(0, -1).join('/') : '';
  let tabEntries = entries;
  if (!tabEntries.length && prefix) {
    tabEntries = (manifest.routes ?? [])
      .filter((route) => route.name.startsWith(`${prefix}/`))
      .map((route) => ({ name: route.name.slice(prefix.length + 1), options: {} }));
  }
  const visible = tabEntries.filter((entry) => entry.options?.href !== null);
  const index = Math.max(0, visible.findIndex((entry) => entry.name === routeName.slice(prefix ? prefix.length + 1 : 0) || `${prefix}/${entry.name}` === routeName));
  const emitter = useMemo(() => {
    const listeners = new Map();
    return {
      emit({ type, target, canPreventDefault = false } = {}) {
        let defaultPrevented = false;
        const event = {
          type,
          target,
          canPreventDefault,
          defaultPrevented,
          preventDefault() {
            if (canPreventDefault) {
              defaultPrevented = true;
              event.defaultPrevented = true;
            }
          },
        };
        for (const listener of listeners.get(type) ?? []) listener(event);
        return event;
      },
      addListener(type, listener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(listener);
        return () => listeners.get(type)?.delete(listener);
      },
    };
  }, []);
  const nav = useMemo(() => {
    const navigateTo = (name) => {
      const full = prefix ? `${prefix}/${name}` : name;
      const target = (manifest.routes ?? []).find((route) => route.name === full);
      if (!target) return;
      const w = typeof wx === 'undefined' ? null : wx;
      if (!w) {
        navigation.navigate(`/${target.pattern.replace(/^\//, '')}`);
        return;
      }
      if ((manifest.tabs ?? []).includes(target.page)) {
        w.switchTab({ url: `/${target.page}`, fail() {} });
        return;
      }
      w.reLaunch({ url: `/${target.page}`, fail() {} });
    };
    const navigateToTab = (routeKey) => {
      const entry = visible.find((item) => item.name === routeKey) ?? visible[Number(routeKey)];
      if (entry) navigateTo(entry.name);
    };
    return {
      navigate: navigateTo,
      jumpTo: navigateTo,
      navigateToTab,
      emit: (event) => emitter.emit(event),
      isFocused: () => true,
      canGoBack: () => navigation.canGoBack(),
      getState: () => ({ routes: visible.map((entry) => ({ key: entry.name, name: entry.name })), index }),
      dispatch() {},
      addListener: (type, listener) => emitter.addListener(type, listener),
      setOptions() {},
    };
  }, [prefix, manifest, index, visible, emitter]);
  const state = {
    key: 'tab-root',
    type: 'tab',
    stale: false,
    index,
    routeNames: visible.map((entry) => entry.name),
    routes: visible.map((entry) => ({ key: entry.name, name: entry.name, params: undefined })),
  };
  const hideNativeBar = manifest.tabBarHidden === true;
  useEffect(() => {
    if (hideNativeBar && typeof wx !== 'undefined' && typeof wx.hideTabBar === 'function') wx.hideTabBar({ animation: false, fail() {} });
  }, [hideNativeBar]);
  const descriptors = {};
  for (const entry of visible) {
    const options = { ...screenOptions, ...(entry.options ?? {}) };
    if (options.title == null) options.title = entry.name;
    descriptors[entry.name] = {
      route: state.routes.find((route) => route.name === entry.name),
      options,
      navigation: nav,
      render: () => null,
    };
  }
  const bar = (manifest.tabs ?? []).length && manifest.tabBarHidden !== true ? null
    : typeof tabBar === 'function'
      ? tabBar({ state, descriptors, navigation: nav, emitter, navigateToTab: nav.navigateToTab, insets })
      : createElement(DefaultTabBar, { state, descriptors, navigation: nav, screenOptions });
  return createElement(View, { style: { flex: 1 } },
    createElement(View, { style: [{ flex: 1 }, screenOptions.sceneStyle] }, createElement(Slot)),
    bar);
}

Tabs.Screen = TabsScreenMarker;
Tabs.Screen.isRouterScreen = true;
if (Stack.Screen) Stack.Screen.isRouterScreen = true;

import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error && this.props?.errorView) return this.props.errorView;
    try {
      return this.props?.children ?? null;
    } catch {
      return null;
    }
  }
}

export function useUnstableGlobalHooks() {}
