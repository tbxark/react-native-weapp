import { createElement } from 'react';
import { View } from './components/primitives.js';

const warnedNativeComponents = new Set<string>();

export function createNativeComponent(name?: string) {
  return function NativeComponent(props: any) {
    const label = name || 'unknown';
    if (!warnedNativeComponents.has(label)) {
      warnedNativeComponents.add(label);
      console.warn(
        `[react-native-weapp] Native component "${label}" is stubbed as View; register nativeComponents in config and render via WeappCustomComponent for real WeChat custom components.`,
      );
    }
    return createElement(View, props, props?.children);
  };
}
