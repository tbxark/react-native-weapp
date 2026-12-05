import { createElement, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, View } from './primitives.js';

const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 };

export function Modal({
  children,
  visible = true,
  transparent = false,
  onRequestClose,
  onShow,
  onDismiss,
  style,
  testID,
}: any) {
  const previouslyVisible = useRef(false);
  useEffect(() => {
    if (visible === previouslyVisible.current) return;
    previouslyVisible.current = visible;
    if (visible) onShow?.();
    else onDismiss?.();
  }, [visible, onShow, onDismiss]);
  if (!visible) return null;
  const content = createElement(
    View,
    {
      style: [
        { ...fill, position: 'fixed', zIndex: 1000, backgroundColor: transparent ? 'transparent' : '#fff' },
        style,
      ],
      testID,
    },
    transparent && onRequestClose ? createElement(Pressable, { style: fill, onPress: onRequestClose }) : null,
    children,
  );
  if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__) return content;
  return createElement('root-portal', { attributes: { enable: true } }, content);
}

export function DrawerLayoutAndroid({
  children,
  renderNavigationView,
  drawerWidth = 280,
  drawerPosition = 'left',
  drawerBackgroundColor = '#fff',
  drawerLockMode = 'unlocked',
  onDrawerOpen,
  onDrawerClose,
  style,
  testID,
  ref,
}: any) {
  const [open, setOpen] = useState(false);
  const visible = drawerLockMode === 'locked-open' || (drawerLockMode !== 'locked-closed' && open);
  const previouslyVisible = useRef(false);
  useEffect(() => {
    if (visible === previouslyVisible.current) return;
    previouslyVisible.current = visible;
    if (visible) onDrawerOpen?.();
    else onDrawerClose?.();
  }, [visible, onDrawerOpen, onDrawerClose]);
  useImperativeHandle(ref, () => ({ openDrawer: () => setOpen(true), closeDrawer: () => setOpen(false) }), []);
  return createElement(
    View,
    { style: [{ flex: 1 }, style], testID },
    children,
    visible &&
      createElement(
        View,
        { style: { ...fill, zIndex: 100 } },
        createElement(Pressable, {
          style: { ...fill, backgroundColor: 'rgba(0,0,0,0.32)' },
          disabled: drawerLockMode !== 'unlocked',
          onPress: () => setOpen(false),
        }),
        createElement(
          View,
          {
            style: {
              position: 'absolute',
              top: 0,
              bottom: 0,
              [drawerPosition]: 0,
              width: drawerWidth,
              backgroundColor: drawerBackgroundColor,
            },
          },
          renderNavigationView?.(),
        ),
      ),
  );
}

export function SafeAreaView({ style, ...props }: any) {
  return createElement(View, { ...props, style: [{ paddingBottom: 'env(safe-area-inset-bottom)' }, style] });
}

export function KeyboardAvoidingView({
  behavior,
  enabled = true,
  keyboardVerticalOffset = 0,
  style,
  contentContainerStyle,
  children,
  ...props
}: any) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const api = typeof wx === 'undefined' ? undefined : wx;
    if (!enabled || !behavior || !api?.onKeyboardHeightChange) return;
    const update = ({ height }: any) => setHeight(height);
    api.onKeyboardHeightChange(update);
    return () => api.offKeyboardHeightChange?.(update);
  }, [enabled, behavior]);
  const offset = enabled && height > 0 ? Math.max(0, height - keyboardVerticalOffset) : 0;
  if (behavior === 'position') {
    return createElement(
      View,
      { ...props, style },
      createElement(View, { style: [contentContainerStyle, offset > 0 && { bottom: offset }] }, children),
    );
  }
  const adjust =
    offset > 0 && (behavior === 'height' ? { maxHeight: `calc(100% - ${offset}px)` } : { paddingBottom: offset });
  return createElement(View, { ...props, style: [style, adjust] }, children);
}

export function InputAccessoryView({ nativeID, backgroundColor, style, children }: any) {
  return createElement(View, { nativeID, style: [{ backgroundColor }, style] }, children);
}

function setNavigationColors(backgroundColor: any, barStyle: any) {
  if ((!backgroundColor && !barStyle) || typeof wx === 'undefined' || !wx.setNavigationBarColor) return;
  wx.setNavigationBarColor({
    backgroundColor: backgroundColor ?? (barStyle === 'light-content' ? '#000000' : '#ffffff'),
    frontColor: barStyle === 'light-content' ? '#ffffff' : '#000000',
  });
}

export function StatusBar({ backgroundColor, barStyle }: any) {
  useEffect(() => setNavigationColors(backgroundColor, barStyle), [backgroundColor, barStyle]);
  return null;
}

StatusBar.setBackgroundColor = (color: any) => setNavigationColors(color, undefined);
StatusBar.setBarStyle = (style: any) => setNavigationColors(undefined, style);
