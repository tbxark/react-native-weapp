export { StyleSheet } from './styles.js';
export { Dimensions, useWindowDimensions, PixelRatio, Alert, Keyboard, Appearance, useColorScheme, Vibration, ToastAndroid, AppState } from './apis.js';
export { Animated, Easing, useAnimatedValue } from './animated.js';
export {
  View, Text, Pressable, ScrollView, Image, ImageBackground, TextInput, Button, Switch,
  ActivityIndicator, ProgressBarAndroid, RefreshControl, TouchableHighlight, TouchableNativeFeedback,
  TouchableOpacity, TouchableWithoutFeedback,
  View as unstable_NativeView, Text as unstable_NativeText,
} from './primitives.js';
export { FlatList, SectionList, VirtualizedList, VirtualizedSectionList } from './lists.js';
export { DrawerLayoutAndroid, InputAccessoryView, KeyboardAvoidingView, Modal, SafeAreaView, StatusBar } from './platform-components.js';
export {
  experimental_LayoutConformance, VirtualArray as unstable_VirtualArray,
  VirtualRow as unstable_VirtualRow, VirtualColumn as unstable_VirtualColumn,
  createVirtualCollectionView as unstable_createVirtualCollectionView,
} from './experimental-components.js';
export { View as unstable_VirtualView } from './primitives.js';

export const Platform = {
  OS: 'weapp',
  select(options) {
    if (Object.prototype.hasOwnProperty.call(options, 'weapp')) return options.weapp;
    return options.default;
  },
};
