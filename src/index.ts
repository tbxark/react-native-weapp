export { StyleSheet } from './components/styles.js';
export { Linking } from './apis/linking.js';
export {
  Share, processColor, PlatformColor, AppRegistry, NativeModules, LogBox, UIManager, findNodeHandle,
  I18nManager, AccessibilityInfo, BackHandler, InteractionManager, LayoutAnimation, PermissionsAndroid, ActionSheetIOS,
  DeviceEventEmitter, NativeEventEmitter, TurboModuleRegistry, requireNativeComponent, codegenNativeComponent,
  DevSettings, Settings, unstable_batchedUpdates,
} from './apis/rn-extra.js';
export { Dimensions, useWindowDimensions, PixelRatio, Alert, Keyboard, Appearance, useColorScheme, Vibration, ToastAndroid, AppState } from './apis/apis.js';
export { Animated, Easing, useAnimatedValue } from './components/animated.js';
export {
  View, Text, Pressable, ScrollView, Image, ImageBackground, TextInput, Button, Switch,
  ActivityIndicator, ProgressBarAndroid, RefreshControl, TouchableHighlight, TouchableNativeFeedback,
  TouchableOpacity, TouchableWithoutFeedback,
  View as unstable_NativeView, Text as unstable_NativeText,
} from './components/primitives.js';
export { FlatList, SectionList, VirtualizedList, VirtualizedSectionList } from './components/lists.js';
export { DrawerLayoutAndroid, InputAccessoryView, KeyboardAvoidingView, Modal, SafeAreaView, StatusBar } from './components/platform-components.js';
export {
  experimental_LayoutConformance, VirtualArray as unstable_VirtualArray,
  VirtualRow as unstable_VirtualRow, VirtualColumn as unstable_VirtualColumn,
  createVirtualCollectionView as unstable_createVirtualCollectionView,
} from './components/experimental-components.js';
export { View as unstable_VirtualView } from './components/primitives.js';

export const Platform = {
  OS: 'weapp',
  select(options: any) {
    if (Object.prototype.hasOwnProperty.call(options, 'weapp')) return options.weapp;
    if (Object.prototype.hasOwnProperty.call(options, 'native')) return options.native;
    return options.default;
  },
  Version: typeof wx === 'undefined' ? '0' : wx.getAppBaseInfo?.().SDKVersion ?? '0',
  isPad: false,
  isTV: false,
  isTesting: false,
  isDisableAnimations: false,
  constants: { reactNativeVersion: { major: 0, minor: 88, patch: 0 }, systemName: 'weapp' },
};
