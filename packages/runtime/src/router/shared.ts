import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

/**
 * Reactive store bridging JS logic-layer state across isolated Mini Program Page React roots.
 */
export interface SharedContext<T> {
  get: () => T;
  set: (next: T | ((previous: T) => T)) => void;
  reset: () => void;
  subscribe: (listener: () => void) => () => void;
  useSharedState: () => [T, (next: T | ((previous: T) => T)) => void];
  useValue: () => T;
  Provider: (props: { value?: T; children?: any }) => any;
}

/** Creates a cross-page shared store backed by `useSyncExternalStore` over the WeChat logic layer. */
export function createSharedContext<T>(initialValue: T | (() => T)): SharedContext<T> {
  const resolveInitial = (): T => (typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue);
  let initialized = false;
  let mutated = false;
  let current!: T;
  const listeners = new Set<() => void>();

  const get = (): T => {
    if (!initialized) {
      current = resolveInitial();
      initialized = true;
    }
    return current;
  };

  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };

  const set = (next: T | ((previous: T) => T)): void => {
    const previous = get();
    const resolved = typeof next === 'function' ? (next as (prev: T) => T)(previous) : next;
    mutated = true;
    if (Object.is(previous, resolved)) return;
    current = resolved;
    notify();
  };

  const reset = (): void => {
    current = resolveInitial();
    initialized = true;
    mutated = false;
    notify();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const useValue = (): T => useSyncExternalStore(subscribe, get, get);

  const useSharedState = (): [T, (next: T | ((previous: T) => T)) => void] => {
    const value = useValue();
    return [value, set];
  };

  function Provider({ value, children }: { value?: T; children?: any }): any {
    useEffect(() => {
      if (value !== undefined && !mutated) set(value);
    }, []);
    return children ?? null;
  }

  return { get, set, reset, subscribe, useSharedState, useValue, Provider };
}

export interface SubRouteEntry {
  key: string;
  name: string;
  params: Record<string, any>;
}

export interface SubNavigationApi {
  current: SubRouteEntry;
  stack: readonly SubRouteEntry[];
  push: (name: string, params?: Record<string, any>) => void;
  replace: (name: string, params?: Record<string, any>) => void;
  back: () => boolean;
  popToTop: () => void;
  canGoBack: () => boolean;
}

const SubNavigationContext = createContext<SubNavigationApi | null>(null);

export interface SubNavigatorProps {
  screens?: Record<string, (props: any) => any>;
  initialRoute?: string;
  initialParams?: Record<string, any>;
  renderScreen?: (entry: SubRouteEntry) => any;
}

/**
 * In-page memory-stack sub-router avoiding WeChat's 10-page native stack limit for deep multi-step flows.
 */
export function SubNavigator({ screens, initialRoute, initialParams, renderScreen }: SubNavigatorProps): any {
  const sequenceRef = useRef(0);
  const startName = initialRoute ?? (screens ? Object.keys(screens)[0] : '');
  const [stack, setStack] = useState<SubRouteEntry[]>(() => {
    if (!startName) {
      throw new Error('SubNavigator requires an initialRoute or non-empty screens map.');
    }
    return [{ key: 'sub-0', name: startName, params: initialParams ?? {} }];
  });
  const stackRef = useRef<SubRouteEntry[]>(stack);
  stackRef.current = stack;

  const push = useCallback((name: string, params: Record<string, any> = {}) => {
    const key = `sub-${++sequenceRef.current}`;
    setStack((previous) => [...previous, { key, name, params }]);
  }, []);

  const replace = useCallback((name: string, params: Record<string, any> = {}) => {
    const key = `sub-${++sequenceRef.current}`;
    setStack((previous) => [...previous.slice(0, -1), { key, name, params }]);
  }, []);

  const back = useCallback((): boolean => {
    const popped = stackRef.current.length > 1;
    if (popped) {
      setStack((previous) => (previous.length <= 1 ? previous : previous.slice(0, -1)));
    }
    return popped;
  }, []);

  const popToTop = useCallback(() => {
    setStack((previous) => (previous.length <= 1 ? previous : [previous[0]]));
  }, []);

  const current = stack[stack.length - 1];
  const api = useMemo<SubNavigationApi>(
    () => ({
      current,
      stack,
      push,
      replace,
      back,
      popToTop,
      canGoBack: () => stackRef.current.length > 1,
    }),
    [current, stack, push, replace, back, popToTop],
  );

  let content: any;
  if (renderScreen) {
    content = renderScreen(current);
  } else {
    const Screen = screens?.[current.name];
    if (!Screen) {
      throw new Error(`Unknown SubNavigator route: "${current.name}".`);
    }
    content = createElement(Screen, { route: current, params: current.params });
  }

  return createElement(SubNavigationContext.Provider, { value: api }, content);
}

/** Returns the active in-page SubNavigator controls. */
export function useSubNavigation(): SubNavigationApi {
  const context = useContext(SubNavigationContext);
  if (!context) {
    throw new Error('useSubNavigation must be used inside a <SubNavigator>.');
  }
  return context;
}

/** Returns the current in-page SubNavigator route and params. */
export function useSubRoute(): SubRouteEntry {
  return useSubNavigation().current;
}
