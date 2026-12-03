import { createElement } from 'react';
import { View } from './primitives.js';

export function createNativeComponent() {
  return function NativeComponent(props: any) {
    return createElement(View, props, props?.children);
  };
}
