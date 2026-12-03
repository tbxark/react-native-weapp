import { useEffect } from 'react';

function apply(style: any, backgroundColor: any) {
  if (typeof wx === 'undefined' || typeof wx.setNavigationBarColor !== 'function') return;
  if (style === 'auto' && backgroundColor == null) return;
  wx.setNavigationBarColor({
    frontColor: style === 'light' ? '#ffffff' : '#000000',
    backgroundColor: backgroundColor ?? (style === 'light' ? '#000000' : '#ffffff'),
  });
}

export function StatusBar({ style = 'auto', backgroundColor }: any) {
  useEffect(() => apply(style, backgroundColor), [style, backgroundColor]);
  return null;
}
export function setStatusBarStyle(style: any) {
  apply(style, undefined);
}
export function setStatusBarBackgroundColor(backgroundColor: any) {
  apply('auto', backgroundColor);
}
export function setStatusBarHidden() {}
export function setStatusBarTranslucent() {}
export function setStatusBarNetworkActivityIndicatorVisible() {}
export const StatusBarStyle = { light: 'light', dark: 'dark', auto: 'auto' };
export const StatusBarAnimation = { none: 'none', fade: 'fade', slide: 'slide' };
export default {
  StatusBar,
  setStatusBarStyle,
  setStatusBarBackgroundColor,
  setStatusBarHidden,
  setStatusBarTranslucent,
  setStatusBarNetworkActivityIndicatorVisible,
  StatusBarStyle,
  StatusBarAnimation,
};
