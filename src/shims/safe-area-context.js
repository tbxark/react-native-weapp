import { createContext, createElement, useContext, useEffect, useState } from 'react';
import { View } from '../primitives.js';

const customNav = typeof __RN_WEAPP_CUSTOM_NAV__ === 'undefined' ? false : __RN_WEAPP_CUSTOM_NAV__;

function computeInsets() {
  if (typeof wx === 'undefined' || typeof wx.getWindowInfo !== 'function') {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const info = wx.getWindowInfo() ?? {};
  const safe = info.safeArea ?? { top: 0, right: info.windowWidth ?? 0, bottom: info.screenHeight ?? 0, left: 0 };
  return {
    top: customNav ? (safe.top ?? 0) : 0,
    right: Math.max(0, (info.windowWidth ?? 0) - (safe.right ?? info.windowWidth ?? 0)),
    bottom: Math.max(0, (info.screenHeight ?? 0) - (safe.bottom ?? info.screenHeight ?? 0)),
    left: safe.left ?? 0,
  };
}
function computeFrame() {
  if (typeof wx === 'undefined' || typeof wx.getWindowInfo !== 'function') return { x: 0, y: 0, width: 0, height: 0 };
  const info = wx.getWindowInfo() ?? {};
  return { x: 0, y: 0, width: info.windowWidth ?? 0, height: info.windowHeight ?? 0 };
}

export const SafeAreaInsetsContext = createContext(null);
export const SafeAreaFrameContext = createContext(null);
export const initialWindowMetrics = { frame: computeFrame(), insets: computeInsets() };

function useMetrics() {
  const [metrics, setMetrics] = useState({ insets: computeInsets(), frame: computeFrame() });
  useEffect(() => {
    if (typeof wx === 'undefined' || typeof wx.onWindowResize !== 'function') return undefined;
    const update = () => setMetrics({ insets: computeInsets(), frame: computeFrame() });
    wx.onWindowResize(update);
    return () => wx.offWindowResize?.(update);
  }, []);
  return metrics;
}

export function SafeAreaProvider({ children, initialMetrics, ...rest }) {
  const live = useMetrics();
  const metrics = initialMetrics ?? live;
  return createElement(SafeAreaInsetsContext.Provider, { value: metrics.insets },
    createElement(SafeAreaFrameContext.Provider, { value: metrics.frame },
      createElement(View, { style: { flex: 1 }, ...rest }, children)));
}
export function useSafeAreaInsets() {
  return useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
}
export function useSafeAreaFrame() {
  return useContext(SafeAreaFrameContext) ?? { x: 0, y: 0, width: 0, height: 0 };
}
const edgeKeys = { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' };
export function SafeAreaView({ children, edges = ['top', 'right', 'bottom', 'left'], mode = 'padding', style, ...rest }) {
  const insets = useSafeAreaInsets();
  const insetStyle = {};
  for (const edge of edges) {
    if (edgeKeys[edge]) insetStyle[`${mode}${edgeKeys[edge]}`] = insets[edge];
  }
  return createElement(View, { style: [insetStyle, style], ...rest }, children);
}
export function SafeAreaListener({ children }) {
  return typeof children === 'function' ? children({ insets: useSafeAreaInsets(), frame: useSafeAreaFrame() }) : children;
}
export function withSafeAreaInsets(Component) {
  return function WithSafeAreaInsets(props) {
    return createElement(Component, { ...props, insets: useSafeAreaInsets() });
  };
}
export function useSafeAreaEnv() {
  return null;
}
export default {
  SafeAreaProvider, SafeAreaView, useSafeAreaInsets, useSafeAreaFrame, SafeAreaInsetsContext, SafeAreaFrameContext,
  initialWindowMetrics, SafeAreaListener, withSafeAreaInsets,
};
