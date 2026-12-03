import { Animated, Easing } from '../components/animated.js';
import { Appearance, Dimensions, Keyboard, PixelRatio, useColorScheme } from './apis.js';
import { createNativeComponent } from '../native-component.js';
import { Platform } from '../index.js';
import { Image, Text, TextInput, View } from '../components/primitives.js';
import { StyleSheet } from '../components/styles.js';

export const codegenNativeComponent = createNativeComponent;
export const requireNativeComponent = createNativeComponent;
export const TextInputState = {
  currentlyFocusedInput: () => null,
  focusTextInput() {},
  blurTextInput() {},
  registerInput() {},
  unregisterInput() {},
  isTextInput: () => false,
};
export function AppContainer({ children }: any) {
  return children;
}
export function PressabilityDebugView() {
  return null;
}
export const PressabilityDebug = {
  PressabilityDebugView,
  isEnabled: () => false,
  setEnabled() {},
};
export {
  Appearance, Animated, Dimensions, Easing, Image, Keyboard, PixelRatio, Platform, StyleSheet, Text, TextInput, useColorScheme, View,
};
