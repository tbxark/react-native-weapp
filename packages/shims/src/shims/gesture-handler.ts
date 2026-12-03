import { createElement } from 'react';
import { FlatList } from '@react-native-weapp/components/components/lists';
import {
  Pressable,
  ScrollView,
  Switch,
  TextInput,
  TouchableHighlight,
  TouchableNativeFeedback,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from '@react-native-weapp/components/components/primitives';
export {
  FlatList,
  ScrollView,
  Switch,
  TextInput,
  TouchableOpacity,
  TouchableHighlight,
  TouchableWithoutFeedback,
  TouchableNativeFeedback,
};

export function GestureHandlerRootView({ children, style, ...rest }: any) {
  return createElement(View, { style: [{ flex: 1 }, style], ...rest }, children);
}
export function GestureDetector({ children }: any) {
  return children;
}

function chainable() {
  return new Proxy(
    {},
    {
      get(target: any, property: any) {
        if (property === 'toJSON' || property === 'then') return undefined;
        if (!(property in target)) target[property] = () => chainableInstance;
        return target[property];
      },
    },
  );
}
const chainableInstance = new Proxy(
  {},
  {
    get(target: any, property: any) {
      if (property === 'then') return undefined;
      if (!(property in target)) target[property] = () => chainableInstance;
      return target[property];
    },
  },
);

function builder() {
  return chainableInstance;
}
export const Gesture = {
  Pan: builder,
  Tap: builder,
  LongPress: builder,
  Pinch: builder,
  Rotation: builder,
  Fling: builder,
  ForceTouch: builder,
  Native: builder,
  Manual: builder,
  Hover: builder,
  Race: (...gestures: any[]) => gestures,
  Simultaneous: (...gestures: any[]) => gestures,
  Exclusive: (...gestures: any[]) => gestures,
};
export function gestureHandlerRootHOC(Component: any) {
  return Component;
}
export const State = { UNDETERMINED: 0, FAILED: 1, BEGAN: 2, CANCELLED: 3, ACTIVE: 4, END: 5 };
export const Directions = { RIGHT: 1, LEFT: 2, UP: 4, DOWN: 8 };
export const GestureStateManager = { create: () => ({ begin() {}, activate() {}, fail() {}, end() {} }) };

function passthrough(Component: any) {
  return function Passthrough({ children, ...props }: any) {
    return createElement(Component, props, children);
  };
}
export const Swipeable = passthrough(View);
export const ReanimatedSwipeable = passthrough(View);
export const DrawerLayout = passthrough(View);
export const RectButton = passthrough(Pressable);
export const BaseButton = passthrough(Pressable);
export const BorderlessButton = passthrough(Pressable);
export const PureNativeButton = passthrough(Pressable);
export const RawButton = passthrough(Pressable);
export function enableExperimentalWebImplementation() {}
export function enableLegacyWebImplementation() {}
export default { GestureHandlerRootView, GestureDetector, Gesture, gestureHandlerRootHOC, State, Directions };
