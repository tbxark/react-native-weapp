import { createElement, useContext, useEffect, useMemo, useState, cloneElement, Children, isValidElement } from 'react';
import 'react-native-weapp:router-manifest';
import { navigation, resolveHref, getManifest } from '@react-native-weapp/runtime/router/router';
import { RouteContext, FocusContext, Slot } from '@react-native-weapp/runtime/router/page';
import { Text, View, Pressable } from '@react-native-weapp/components/components/primitives';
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

export function useFocusEffect(effect: any) {
  const focus = useContext(FocusContext);
  useEffect(() => {
    let cleanup: any;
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
    const unsubscribe = focus.subscribe((value: any) => {
      if (value) run();
      else stop();
    });
    return () => {
      unsubscribe();
      stop();
    };
  }, [focus, effect]);
}

function applyTitle(title: any) {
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
  return useMemo(
    () => ({
      navigate(name: any, params: any) {
        const href =
          typeof name === 'string' && params && typeof params === 'object' ? { pathname: name, params } : name;
        navigation.navigate(href);
      },
      push: (href: any) => navigation.push(href),
      replace: (href: any) => navigation.replace(href),
      goBack: () => navigation.back(),
      canGoBack: () => navigation.canGoBack(),
      setOptions(options: any = {}) {
        applyTitle(typeof options.headerTitle === 'string' ? options.headerTitle : options.title);
      },
      addListener(type: any, callback: any) {
        if ((type === 'focus' || type === 'blur') && focus) {
          return focus.subscribe((value: any) => {
            if ((type === 'focus') === value) callback({ type });
          });
        }
        return () => {};
      },
      isFocused: () => (focus ? focus.focused : true),
      getParent: () => undefined,
      dispatch() {},
      getState: () => ({ routes: [{ name: context?.route?.name }], index: 0 }),
      setParams: (params: any) => context?.setParams?.(params),
    }),
    [focus, context],
  );
}

export function Link({ href, replace, push, asChild, style, children, onPress, ...rest }: any) {
  const press = (event: any) => {
    onPress?.(event);
    if (event?.defaultPrevented || (typeof event?.isDefaultPrevented === 'function' && event.isDefaultPrevented()))
      return;
    if (replace) navigation.replace(href);
    else if (push) navigation.push(href);
    else navigation.navigate(href);
  };
  if (asChild) {
    const child = Children.only(children);
    if (isValidElement(child)) {
      const element = child as any;
      return cloneElement(element, {
        onPress: (event: any) => {
          element.props?.onPress?.(event);
          press(event);
        },
      });
    }
  }
  return createElement(Text, { ...rest, style, onPress: press }, children);
}

export function Redirect({ href }: any) {
  useEffect(() => {
    navigation.replace(href);
  }, []);
  return null;
}

function collectScreens(children: any) {
  const entries: any[] = [];
  const visit = (child: any) => {
    if (!isValidElement(child)) return;
    if ((child.type as any)?.isRouterScreen) {
      entries.push(child.props);
      return;
    }
    if ((child.props as any)?.children) Children.forEach((child.props as any).children, visit);
  };
  Children.forEach(children, visit);
  return entries;
}

function matchScreenOptions(entries: any, name: any, screenOptions: any) {
  const group = name?.split('/')?.[0];
  const found =
    entries.find((entry: any) => entry.name === name) ??
    (group && /^\(.*\)$/.test(group) ? entries.find((entry: any) => entry.name === group) : undefined);
  return { ...(screenOptions ?? {}), ...(found?.options ?? {}) };
}

export function Stack({ screenOptions, children }: any) {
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

Stack.Screen = function StackScreen(props: any) {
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

function DefaultTabBar({ state, descriptors, navigation: nav, screenOptions }: any) {
  return createElement(
    View,
    {
      style: [{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#ddd' }, screenOptions?.tabBarStyle],
    },
    state.routes.map((route: any, index: any) => {
      const focused = state.index === index;
      const options = descriptors[route.key]?.options ?? {};
      const color = focused
        ? (screenOptions?.tabBarActiveTintColor ?? '#111')
        : (screenOptions?.tabBarInactiveTintColor ?? '#888');
      const label = options.tabBarLabel ?? options.title ?? route.name;
      return createElement(
        Pressable,
        {
          key: route.key,
          style: { flex: 1, alignItems: 'center', paddingVertical: 8 },
          onPress: () => nav.navigate(route.name),
        },
        options.tabBarIcon ? options.tabBarIcon({ focused, color, size: 24 }) : null,
        createElement(
          Text,
          { style: { color, fontWeight: focused ? 'bold' : 'normal', fontSize: 12 } },
          typeof label === 'string' ? label : route.name,
        ),
      );
    }),
  );
}

export function Tabs({ screenOptions = {}, tabBar, children }: any) {
  const context = useContext(RouteContext);
  const manifest = getManifest();
  const insets = (() => {
    try {
      return useSafeAreaInsets() ?? zeroInsets();
    } catch {
      return zeroInsets();
    }
  })();
  const entries = collectScreens(children).filter((entry: any) => entry.name);
  const routeName = context?.route?.name ?? '';
  const prefix = routeName.includes('/') ? routeName.split('/').slice(0, -1).join('/') : '';
  let tabEntries = entries;
  if (!tabEntries.length && prefix) {
    tabEntries = (manifest.routes ?? [])
      .filter((route: any) => route.name.startsWith(`${prefix}/`))
      .map((route: any) => ({ name: route.name.slice(prefix.length + 1), options: {} }));
  }
  const visible = tabEntries.filter((entry: any) => entry.options?.href !== null);
  const index = Math.max(
    0,
    visible.findIndex(
      (entry: any) =>
        entry.name === routeName.slice(prefix ? prefix.length + 1 : 0) || `${prefix}/${entry.name}` === routeName,
    ),
  );
  const emitter = useMemo(() => {
    const listeners = new Map();
    return {
      emit({ type, target, canPreventDefault = false }: any = {}) {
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
      addListener(type: any, listener: any) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(listener);
        return () => listeners.get(type)?.delete(listener);
      },
    };
  }, []);
  const nav = useMemo(() => {
    const navigateTo = (name: any) => {
      const full = prefix ? `${prefix}/${name}` : name;
      const target = (manifest.routes ?? []).find((route: any) => route.name === full);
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
    const navigateToTab = (routeKey: any) => {
      const entry = visible.find((item: any) => item.name === routeKey) ?? visible[Number(routeKey)];
      if (entry) navigateTo(entry.name);
    };
    return {
      navigate: navigateTo,
      jumpTo: navigateTo,
      navigateToTab,
      emit: (event: any) => emitter.emit(event),
      isFocused: () => true,
      canGoBack: () => navigation.canGoBack(),
      getState: () => ({ routes: visible.map((entry: any) => ({ key: entry.name, name: entry.name })), index }),
      dispatch() {},
      addListener: (type: any, listener: any) => emitter.addListener(type, listener),
      setOptions() {},
    };
  }, [prefix, manifest, index, visible, emitter]);
  const state = {
    key: 'tab-root',
    type: 'tab',
    stale: false,
    index,
    routeNames: visible.map((entry: any) => entry.name),
    routes: visible.map((entry: any) => ({ key: entry.name, name: entry.name, params: undefined })),
  };
  const hideNativeBar = manifest.tabBarHidden === true;
  useEffect(() => {
    if (hideNativeBar && typeof wx !== 'undefined' && typeof wx.hideTabBar === 'function')
      wx.hideTabBar({ animation: false, fail() {} });
  }, [hideNativeBar]);
  const descriptors: Record<string, any> = {};
  for (const entry of visible) {
    const options = { ...screenOptions, ...(entry.options ?? {}) };
    if (options.title == null) options.title = entry.name;
    descriptors[entry.name] = {
      route: state.routes.find((route: any) => route.name === entry.name),
      options,
      navigation: nav,
      render: () => null,
    };
  }
  const bar =
    (manifest.tabs ?? []).length && manifest.tabBarHidden !== true
      ? null
      : typeof tabBar === 'function'
        ? tabBar({ state, descriptors, navigation: nav, emitter, navigateToTab: nav.navigateToTab, insets })
        : createElement(DefaultTabBar, { state, descriptors, navigation: nav, screenOptions });
  return createElement(
    View,
    { style: { flex: 1 } },
    createElement(View, { style: [{ flex: 1 }, screenOptions.sceneStyle] }, createElement(Slot)),
    bar,
  );
}

(Tabs as any).Screen = TabsScreenMarker;
(Tabs as any).Screen.isRouterScreen = true;
if ((Stack as any).Screen) (Stack as any).Screen.isRouterScreen = true;

import { Component } from 'react';

export class ErrorBoundary extends Component {
  declare props: any;
  declare state: any;
  constructor(props: any) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: any) {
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
