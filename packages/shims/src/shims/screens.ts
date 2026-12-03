import { createElement } from 'react';
import { View } from '@react-native-weapp/components/components/primitives';

function passthrough(name: any) {
  const component = function ScreenPassthrough({ children, ...props }: any) {
    return createElement(View, props, children);
  };
  component.displayName = name;
  return component;
}
export const Screen = passthrough('Screen');
export const ScreenContainer = passthrough('ScreenContainer');
export const ScreenStack = passthrough('ScreenStack');
export const ScreenStackItem = passthrough('ScreenStackItem');
export const ScreenStackHeaderConfig = passthrough('ScreenStackHeaderConfig');
export const FullWindowOverlay = passthrough('FullWindowOverlay');
export const NativeScreen = passthrough('NativeScreen');
export const NativeScreenContainer = passthrough('NativeScreenContainer');
export const SearchBar = function SearchBar() {
  return null;
};
export function enableScreens() {}
export function enableFreeze() {}
export function screensEnabled() {
  return false;
}
export function useTransitionProgress() {
  return { progress: { value: 0 }, closing: { value: 0 }, goingForward: { value: 0 } };
}
export const isSearchBarAvailableForCurrentPlatform = false;
export const ScreenContext: any = null;
export default {
  Screen,
  ScreenContainer,
  ScreenStack,
  ScreenStackItem,
  ScreenStackHeaderConfig,
  FullWindowOverlay,
  NativeScreen,
  NativeScreenContainer,
  SearchBar,
  enableScreens,
  enableFreeze,
  screensEnabled,
  useTransitionProgress,
  isSearchBarAvailableForCurrentPlatform,
};
