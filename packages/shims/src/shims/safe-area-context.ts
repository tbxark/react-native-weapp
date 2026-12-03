import { createContext, createElement, useContext, useEffect, useState } from 'react';
import { Dimensions } from '@react-native-weapp/components/apis/apis';
import { View } from '@react-native-weapp/components/components/primitives';

const customNav = typeof __RN_WEAPP_CUSTOM_NAV__ === 'undefined' ? false : __RN_WEAPP_CUSTOM_NAV__;
const zeroInsets: Record<string, any> = { top: 0, right: 0, bottom: 0, left: 0 };
const zeroFrame: Record<string, any> = { x: 0, y: 0, width: 0, height: 0 };
const emptyMetrics = { insets: zeroInsets, frame: zeroFrame };

function readMetrics() {
  const info = typeof wx === 'undefined' ? undefined : wx.getWindowInfo?.();
  if (!info) {
    if (!globalThis.window) return null;
    const { width, height } = Dimensions.get('window');
    return { frame: { x: 0, y: 0, width, height }, insets: zeroInsets };
  }
  const width = info.windowWidth ?? 0;
  const screenHeight = info.screenHeight ?? 0;
  const safe = info.safeArea;
  return {
    frame: { x: 0, y: 0, width, height: info.windowHeight ?? 0 },
    insets: {
      top: customNav ? (safe?.top ?? 0) : 0,
      right: Math.max(0, width - (safe?.right ?? width)),
      bottom: Math.max(0, screenHeight - (safe?.bottom ?? screenHeight)),
      left: safe?.left ?? 0,
    },
  };
}

export const SafeAreaInsetsContext = createContext(null);
export const SafeAreaFrameContext = createContext(null);
export const initialWindowMetrics = readMetrics() ?? emptyMetrics;

export function SafeAreaProvider({ children, initialMetrics, ...rest }: any) {
  const [metrics, setMetrics] = useState<any>(() => initialMetrics ?? readMetrics() ?? emptyMetrics);
  useEffect(() => {
    const update = () => {
      const next: any = readMetrics();
      if (!next) return;
      setMetrics((current: any) =>
        Object.keys(next.frame).every((key: any) => current.frame[key] === next.frame[key]) &&
        Object.keys(next.insets).every((key: any) => current.insets[key] === next.insets[key])
          ? current
          : next,
      );
    };
    const subscription = Dimensions.addEventListener('change', update);
    update();
    return () => subscription.remove();
  }, []);
  return createElement(
    SafeAreaInsetsContext.Provider,
    { value: metrics.insets },
    createElement(
      SafeAreaFrameContext.Provider,
      { value: metrics.frame },
      createElement(View, { style: { flex: 1 }, ...rest }, children),
    ),
  );
}
export function useSafeAreaInsets() {
  return useContext(SafeAreaInsetsContext) ?? zeroInsets;
}
export function useSafeAreaFrame() {
  return useContext(SafeAreaFrameContext) ?? zeroFrame;
}
const edgeKeys: Record<string, string> = { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' };
export function SafeAreaView({
  children,
  edges = ['top', 'right', 'bottom', 'left'],
  mode = 'padding',
  style,
  ...rest
}: any) {
  const insets = useSafeAreaInsets();
  const insetStyle: Record<string, any> = {};
  for (const edge of edges) {
    if (edgeKeys[edge]) insetStyle[`${mode}${edgeKeys[edge]}`] = insets[edge];
  }
  return createElement(View, { style: [insetStyle, style], ...rest }, children);
}
export function SafeAreaListener({ children }: any) {
  return typeof children === 'function'
    ? children({ insets: useSafeAreaInsets(), frame: useSafeAreaFrame() })
    : children;
}
export function withSafeAreaInsets(Component: any) {
  return function WithSafeAreaInsets(props: any) {
    return createElement(Component, { ...props, insets: useSafeAreaInsets() });
  };
}
export function useSafeAreaEnv() {
  return null;
}
export default {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
  useSafeAreaFrame,
  SafeAreaInsetsContext,
  SafeAreaFrameContext,
  initialWindowMetrics,
  SafeAreaListener,
  withSafeAreaInsets,
};
