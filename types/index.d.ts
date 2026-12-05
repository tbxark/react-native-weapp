import type { ComponentType, ReactElement, ReactNode, Ref } from 'react';
export type {
  WeappButtonProps,
  WeappOpenType,
  PhoneNumberCredential,
  UserInfoCredential,
  LoginOptions,
  WeappNativeProps,
  WeappNativeMapAttributes,
  WeappNativeVideoAttributes,
  WeappNativeWebViewAttributes,
  WeappNativeEvent,
} from './wx.js';

export type Style = Record<string, string | number | null | undefined | readonly Record<string, string | number>[]>;
export type StyleProp = Style | false | null | undefined | readonly StyleProp[];

export interface RenderOptimizationOptions {
  staticIslands?: boolean;
  keyedChildren?: boolean;
  metrics?: boolean;
  suspendHiddenUpdates?: boolean;
}

export interface SubpackageConfig {
  root: string;
  name?: string;
  pages: Record<string, string>;
  independent?: boolean;
}

export interface PreloadRuleConfig {
  network?: 'all' | 'wifi';
  packages: string[];
}

export interface FontConfig {
  mode?: 'inline' | 'remote';
  publicBaseUrl?: string;
  inlineThresholdBytes?: number;
  outDir?: string;
}

export interface NativeComponentConfig {
  tag?: string;
  path: string;
  props?: string[];
  events?: string[];
}

export interface PluginConfig {
  version: string;
  provider: string;
}

export interface ExperimentalOptions {
  /** Override WeChat component framework ('exparser' by default; 'glass-easel' enables spliceArrayDataOnPath when supported). */
  componentFramework?: 'exparser' | 'glass-easel';
  /** Experimental renderer ('webview' by default; 'skyline' requires real device verification). */
  renderer?: 'webview' | 'skyline';
  /** Forwarded rendererOptions in app.json when experimental.renderer is configured. */
  rendererOptions?: Record<string, unknown>;
}

export interface WeappBuildConfig {
  pages?: Record<string, string>;
  subpackages?: SubpackageConfig[];
  preloadRule?: Record<string, PreloadRuleConfig>;
  hosts?: string[] | 'auto';
  fonts?: FontConfig;
  flowPackages?: string[];
  nativeComponents?: Record<string, NativeComponentConfig>;
  plugins?: Record<string, PluginConfig>;
  outDir?: string;
  projectName?: string;
  appid?: string;
  window?: Record<string, unknown>;
  requiredPrivateInfos?: string[];
  permission?: Record<string, { desc: string }>;
  share?: { message?: boolean; timeline?: boolean };
  web?: boolean | { outDir?: string; title?: string };
  unit?: 'px' | 'rpx';
  rpxRatio?: number;
  alias?: Record<string, string | false>;
  exclude?: (string | RegExp)[];
  define?: Record<string, unknown>;
  env?: boolean;
  shims?: boolean | Record<string, boolean>;
  expoConfig?: string | Record<string, unknown>;
  router?: {
    appDir: string;
    initialRoute?: string;
    tabBar?: {
      hidden?: boolean;
      color?: string;
      selectedColor?: string;
      backgroundColor?: string;
      borderStyle?: string;
      list: { route: string; text?: string; iconPath?: string; selectedIconPath?: string }[];
    };
  };
  optimizeImages?: true | { quality?: number; format?: 'keep' | 'webp' };
  reactCompiler?: boolean;
  initialRenderingCache?: 'static' | 'dynamic';
  renderOptimization?: RenderOptimizationOptions;
  experimental?: ExperimentalOptions;
}

export interface LayoutRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type LayoutEvent = NativeEvent<{ layout: LayoutRectangle }>;
export interface ViewProps {
  children?: ReactNode;
  style?: StyleProp;
  testID?: string;
  nativeID?: string;
  pointerEvents?: 'none' | 'auto' | 'box-none' | 'box-only';
  onLayout?: (event: LayoutEvent) => void;
  /** Render children in an isolated rn-segment Custom Component subtree to localize setData updates. */
  isolate?: boolean;
}

interface KeyedChildrenProps {
  /** Use keyed transfer for this list when enabled in the WeChat build. */
  keyedChildren?: boolean;
}

export interface NativeEvent<T> {
  type: string;
  timeStamp: number;
  nativeEvent: T;
}

export type PressEvent = NativeEvent<{ pageX?: number; pageY?: number }>;
export interface TextProps extends ViewProps {
  selectable?: boolean;
  numberOfLines?: number;
  onPress?: (event: PressEvent) => void;
  onLongPress?: (event: PressEvent) => void;
}

export interface PressableProps extends Omit<ViewProps, 'children' | 'style'> {
  children?: ReactNode | ((state: { pressed: boolean }) => ReactNode);
  style?: StyleProp | ((state: { pressed: boolean }) => StyleProp);
  disabled?: boolean;
  onPress?: (event: PressEvent) => void;
  onLongPress?: (event: PressEvent) => void;
  onPressIn?: (event: PressEvent) => void;
  onPressOut?: (event: PressEvent) => void;
}

export interface RefreshControlProps {
  refreshing: boolean;
  onRefresh?: () => void;
  progressBackgroundColor?: string;
  tintColor?: string;
}

export interface ScrollViewHandle {
  scrollTo(options?: { x?: number; y?: number; animated?: boolean }): void;
  scrollToEnd(options?: { animated?: boolean }): void;
}

export interface ScrollViewProps extends ViewProps, KeyedChildrenProps {
  contentContainerStyle?: StyleProp;
  horizontal?: boolean;
  scrollEnabled?: boolean;
  contentOffset?: { x: number; y: number };
  onScroll?: (
    event: NativeEvent<{ contentOffset: { x: number; y: number }; contentSize: { width?: number; height?: number } }>,
  ) => void;
  onEndReached?: (info: { distanceFromEnd: number }) => void;
  lowerThreshold?: number;
  refreshControl?: ReactElement<RefreshControlProps>;
  showsVerticalScrollIndicator?: boolean;
  showsHorizontalScrollIndicator?: boolean;
  bounces?: boolean;
  pagingEnabled?: boolean;
  scrollIntoView?: string;
  scrollAnchoring?: boolean;
  enableBackToTop?: boolean;
  maintainVisibleContentPosition?: { minIndexForVisible?: number; autoscrollToTopThreshold?: number };
  onScrollBeginDrag?: (event: NativeEvent<Record<string, unknown>>) => void;
  onScrollEndDrag?: (event: NativeEvent<Record<string, unknown>>) => void;
  ref?: Ref<ScrollViewHandle>;
}

export function View(props: ViewProps & KeyedChildrenProps): ReactElement;
export function Text(props: TextProps): ReactElement;
export function Pressable(props: PressableProps): ReactElement;
export function ScrollView(props: ScrollViewProps): ReactElement;
export function RefreshControl(props: RefreshControlProps): null;

export interface ImageSource {
  uri: string;
  width?: number;
  height?: number;
}
export interface ImageProps extends Omit<ViewProps, 'children'> {
  source?: ImageSource | readonly ImageSource[] | string | number;
  src?: string;
  resizeMode?: 'cover' | 'contain' | 'stretch' | 'center' | 'repeat' | 'widthFix' | 'heightFix';
  loading?: 'eager' | 'lazy';
  webp?: boolean;
  showMenuByLongpress?: boolean;
  fadeIn?: boolean;
  onLoadStart?: () => void;
  onLoad?: (event: NativeEvent<{ source: ImageSource }>) => void;
  onError?: (event: NativeEvent<{ error: string }>) => void;
  onLoadEnd?: () => void;
}
export function Image(props: ImageProps): ReactElement;
export function ImageBackground(props: ImageProps & { children?: ReactNode; imageStyle?: StyleProp }): ReactElement;

export interface TextInputHandle {
  focus(): void;
  blur(): void;
  clear(): void;
}
export type TextInputEvent = NativeEvent<{ text: string; target: number }>;
export interface TextInputProps extends Omit<ViewProps, 'children'> {
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  placeholderTextColor?: string;
  multiline?: boolean;
  editable?: boolean;
  readOnly?: boolean;
  secureTextEntry?: boolean;
  keyboardType?: string;
  inputMode?: string;
  returnKeyType?: string;
  enterKeyHint?: string;
  maxLength?: number;
  autoFocus?: boolean;
  cursorColor?: string;
  selectionColor?: string;
  selection?: { start: number; end?: number };
  holdKeyboard?: boolean;
  alwaysEmbed?: boolean;
  autoHeight?: boolean;
  /** `false` keeps the keyboard open after the return key (WeChat `confirm-hold`). */
  blurOnSubmit?: boolean;
  submitBehavior?: 'submit' | 'blurAndSubmit' | 'newline';
  onChangeText?: (text: string) => void;
  onChange?: (event: TextInputEvent) => void;
  onFocus?: (event: TextInputEvent) => void;
  onBlur?: (event: TextInputEvent) => void;
  onSubmitEditing?: (event: TextInputEvent) => void;
  onEndEditing?: (event: TextInputEvent) => void;
  onKeyboardHeightChange?: (event: NativeEvent<{ height: number; duration?: number }>) => void;
  onNicknameReview?: (event: NativeEvent<{ pass: boolean; timeout?: boolean }>) => void;
  ref?: Ref<TextInputHandle>;
}
export function TextInput(props: TextInputProps): ReactElement;
export function Switch(
  props: Omit<ViewProps, 'children'> & {
    value?: boolean;
    disabled?: boolean;
    trackColor?: { true?: string; false?: string };
    onValueChange?: (value: boolean) => void;
    onChange?: (event: NativeEvent<{ value: boolean }>) => void;
  },
): ReactElement;
export function Button(props: {
  title: string;
  color?: string;
  disabled?: boolean;
  testID?: string;
  onPress?: (event: PressEvent) => void;
}): ReactElement;
export function ActivityIndicator(
  props: Omit<ViewProps, 'children'> & {
    animating?: boolean;
    hidesWhenStopped?: boolean;
    color?: string;
    size?: 'small' | 'large' | number;
  },
): ReactElement | null;
export function ProgressBarAndroid(
  props: Omit<ViewProps, 'children'> & { progress?: number; indeterminate?: boolean; color?: string },
): ReactElement;

export function TouchableOpacity(
  props: Omit<PressableProps, 'style' | 'children'> & {
    activeOpacity?: number;
    style?: StyleProp;
    children?: ReactNode;
  },
): ReactElement;
export function TouchableHighlight(
  props: Parameters<typeof TouchableOpacity>[0] & { underlayColor?: string },
): ReactElement;
export function TouchableNativeFeedback(
  props: Parameters<typeof TouchableHighlight>[0] & { background?: { color?: string } },
): ReactElement;
export namespace TouchableNativeFeedback {
  function Ripple(color: string, borderless?: boolean, radius?: number): { color: string };
  function SelectableBackground(): { color?: string };
  function SelectableBackgroundBorderless(): { color?: string };
  function canUseNativeForeground(): boolean;
}
export const TouchableWithoutFeedback: typeof Pressable;

export interface ViewToken<T> {
  item: T;
  key: string;
  index: number;
  isViewable: boolean;
  section?: unknown;
}
export interface ViewabilityConfig {
  itemVisiblePercentThreshold?: number;
  viewAreaCoveragePercentThreshold?: number;
  minimumViewTime?: number;
  waitForInteraction?: boolean;
}
export interface ListHandle {
  scrollToIndex(options: { index: number; animated?: boolean; viewPosition?: number; viewOffset?: number }): void;
  scrollToOffset(options: { offset: number; animated?: boolean }): void;
  scrollToEnd(options?: { animated?: boolean }): void;
  scrollToItem<T = unknown>(options: { item: T; animated?: boolean; viewPosition?: number; viewOffset?: number }): void;
  recordInteraction(): void;
  flashScrollIndicators(): void;
  getScrollableNode(): null;
}
export interface ListProps extends Omit<ScrollViewProps, 'children' | 'ref'> {
  ListEmptyComponent?: ReactElement | ComponentType;
  ListHeaderComponent?: ReactElement | ComponentType;
  ListFooterComponent?: ReactElement | ComponentType;
  onRefresh?: () => void;
  refreshing?: boolean;
  initialNumToRender?: number;
  windowSize?: number;
  maxToRenderPerBatch?: number;
  updateCellsBatchingPeriod?: number;
  getItemLayout?: (data: unknown, index: number) => { length: number; offset: number; index: number };
  onEndReachedThreshold?: number;
  onViewableItemsChanged?: (info: { viewableItems: ViewToken<unknown>[]; changed: ViewToken<unknown>[] }) => void;
  viewabilityConfig?: ViewabilityConfig;
  viewabilityConfigCallbackPairs?: {
    viewabilityConfig?: ViewabilityConfig;
    onViewableItemsChanged?: ListProps['onViewableItemsChanged'];
  }[];
  initialScrollIndex?: number;
  scrollEventThrottle?: number;
  ref?: Ref<ListHandle>;
}
export interface ItemInfo<T> {
  item: T;
  index: number;
  separators: {
    highlight(): void;
    unhighlight(): void;
    updateProps(select: 'leading' | 'trailing', props: object): void;
  };
}
export interface FlatListProps<T> extends ListProps {
  data?: ArrayLike<T> | null;
  renderItem?: (info: ItemInfo<T>) => ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  ItemSeparatorComponent?: ComponentType<{ leadingItem: T }>;
  numColumns?: number;
  columnWrapperStyle?: StyleProp;
  extraData?: unknown;
}
export function FlatList<T>(props: FlatListProps<T>): ReactElement;
export function VirtualizedList<T, Data>(
  props: Omit<FlatListProps<T>, 'data'> & {
    data: Data;
    getItem: (data: Data, index: number) => T;
    getItemCount: (data: Data) => number;
  },
): ReactElement;
export interface Section<T> {
  key?: string;
  data: readonly T[];
  renderItem?: (info: ItemInfo<T> & { section: Section<T> }) => ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  ItemSeparatorComponent?: ComponentType<{ section: Section<T>; leadingItem: T }>;
}
export function SectionList<T, S extends Section<T> = Section<T>>(
  props: ListProps & {
    sections: readonly S[];
    renderItem?: (info: ItemInfo<T> & { section: S }) => ReactNode;
    keyExtractor?: (item: T, index: number) => string;
    renderSectionHeader?: (info: { section: S }) => ReactNode;
    renderSectionFooter?: (info: { section: S }) => ReactNode;
    ItemSeparatorComponent?: ComponentType<{ section: S; leadingItem: T }>;
    SectionSeparatorComponent?: ComponentType<{ section: S }>;
  },
): ReactElement;
export const VirtualizedSectionList: typeof SectionList;

export function Modal(
  props: ViewProps & {
    visible?: boolean;
    transparent?: boolean;
    onRequestClose?: () => void;
    onShow?: () => void;
    onDismiss?: () => void;
  },
): ReactElement | null;
export function DrawerLayoutAndroid(
  props: ViewProps & {
    renderNavigationView?: () => ReactNode;
    drawerWidth?: number;
    drawerPosition?: 'left' | 'right';
    drawerBackgroundColor?: string;
    drawerLockMode?: 'unlocked' | 'locked-closed' | 'locked-open';
    onDrawerOpen?: () => void;
    onDrawerClose?: () => void;
    ref?: Ref<{ openDrawer(): void; closeDrawer(): void }>;
  },
): ReactElement;
export function SafeAreaView(props: ViewProps): ReactElement;
export function KeyboardAvoidingView(
  props: ViewProps & {
    behavior?: 'padding' | 'position' | 'height';
    enabled?: boolean;
    keyboardVerticalOffset?: number;
    contentContainerStyle?: StyleProp;
  },
): ReactElement;
export function InputAccessoryView(props: ViewProps & { backgroundColor?: string }): ReactElement;
export type StatusBarStyle = 'default' | 'light-content' | 'dark-content';
export function StatusBar(props: { backgroundColor?: string; barStyle?: StatusBarStyle }): null;
export namespace StatusBar {
  function setBackgroundColor(color: string): void;
  function setBarStyle(style: StatusBarStyle): void;
}

export function experimental_LayoutConformance(props: {
  mode?: 'strict' | 'compatibility';
  children?: ReactNode;
}): ReactNode;
export const unstable_NativeView: typeof View;
export const unstable_NativeText: typeof Text;
export const unstable_VirtualView: typeof View;
export class unstable_VirtualArray<T> {
  constructor(items: ArrayLike<T>);
  readonly size: number;
  at(index: number): T;
}
export interface CollectionProps<T> extends Omit<ViewProps, 'children'> {
  items: { size: number; at(index: number): T };
  itemToKey?: (item: T) => string;
  children: (item: T, key: string) => ReactNode;
}
export function unstable_VirtualColumn<T>(props: CollectionProps<T>): ReactElement;
export function unstable_VirtualRow<T>(props: CollectionProps<T>): ReactElement;
export function unstable_createVirtualCollectionView(
  Layout: ComponentType<ViewProps & { spacer?: ReactNode }>,
  generator?: unknown,
): typeof unstable_VirtualColumn;

export const StyleSheet: {
  create<T extends Record<string, Style>>(styles: T): T;
  flatten(style: StyleProp): Style | undefined;
  compose(first: StyleProp, second: StyleProp): StyleProp;
  absoluteFill: Style;
  hairlineWidth: number;
};

export interface DimensionValue {
  width: number;
  height: number;
  scale: number;
  fontScale: number;
}
export const Dimensions: {
  get(kind: 'window' | 'screen'): DimensionValue;
  /** Subscribes to Mini Program and browser window resize events. */
  addEventListener(
    type: 'change',
    callback: (value: { window: DimensionValue; screen: DimensionValue }) => void,
  ): { remove(): void };
};
export function useWindowDimensions(): DimensionValue;
export const PixelRatio: {
  get(): number;
  getFontScale(): number;
  getPixelSizeForLayoutSize(value: number): number;
  roundToNearestPixel(value: number): number;
};
export interface AlertButton {
  text?: string;
  onPress?: () => void;
  style?: 'cancel' | 'default' | 'destructive';
}
export const Alert: {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: { onDismiss?: () => void }): void;
};
export const Keyboard: {
  dismiss(): void;
  addListener(
    type: 'keyboardDidShow' | 'keyboardDidHide' | 'keyboardWillShow' | 'keyboardWillHide',
    callback: (event?: { endCoordinates: { height: number } }) => void,
  ): { remove(): void };
  removeAllListeners(): void;
};
export const Appearance: {
  getColorScheme(): 'light' | 'dark';
  addChangeListener(callback: (value: { colorScheme: 'light' | 'dark' }) => void): { remove(): void };
};
export function useColorScheme(): 'light' | 'dark';
export const Vibration: { vibrate(pattern?: number | number[]): void; cancel(): void };
export const ToastAndroid: {
  SHORT: 0;
  LONG: 1;
  show(message: string, duration?: number): void;
  showWithGravity(message: string, duration?: number, gravity?: number): void;
  showWithGravityAndOffset(
    message: string,
    duration?: number,
    gravity?: number,
    xOffset?: number,
    yOffset?: number,
  ): void;
};
export const AppState: {
  /** App-level foreground or background state, with or without subscriptions. */
  currentState: 'active' | 'background';
  addEventListener(type: 'change', callback: (state: 'active' | 'background') => void): { remove(): void };
};

export type EasingFunction = (value: number) => number;
export const Easing: {
  linear: EasingFunction;
  ease: EasingFunction;
  quad: EasingFunction;
  cubic: EasingFunction;
  poly(n: number): EasingFunction;
  sin: EasingFunction;
  circle: EasingFunction;
  exp: EasingFunction;
  elastic(bounciness?: number): EasingFunction;
  back(s?: number): EasingFunction;
  bounce: EasingFunction;
  bezier(x1: number, y1: number, x2: number, y2: number): EasingFunction;
  in(easing: EasingFunction): EasingFunction;
  out(easing: EasingFunction): EasingFunction;
  inOut(easing: EasingFunction): EasingFunction;
  step0: EasingFunction;
  step1: EasingFunction;
};
export interface AnimatedNode<T = unknown> {
  addListener(callback: (value: { value: T }) => void): string;
  removeListener(id: string): void;
  removeAllListeners(): void;
  getValue(): T;
  interpolate(config: {
    inputRange: number[];
    outputRange: unknown[];
    extrapolate?: 'extend' | 'clamp' | 'identity';
    extrapolateLeft?: 'extend' | 'clamp' | 'identity';
    extrapolateRight?: 'extend' | 'clamp' | 'identity';
  }): AnimatedNode;
}
export interface AnimatedValueNode extends AnimatedNode<number> {
  setValue(value: number): void;
  getValue(): number;
  __getValue(): number;
  setOffset(value: number): void;
  flattenOffset(): void;
  stopAnimation(callback?: (value: number) => void): void;
  resetAnimation(callback?: (value: number) => void): void;
}
export interface AnimatedValueXYNode {
  x: AnimatedValueNode;
  y: AnimatedValueNode;
  setValue(value: { x?: number; y?: number }): void;
  getLayout(): { left: AnimatedValueNode; top: AnimatedValueNode };
  getTranslateTransform(): [{ translateX: AnimatedValueNode }, { translateY: AnimatedValueNode }];
}
export interface CompositeAnimation {
  start(callback?: (result: { finished: boolean }) => void): void;
  stop(): void;
  reset(): void;
}
export type AnimatedStyle = Record<
  string,
  Style[string] | AnimatedNode | readonly Record<string, string | number | AnimatedNode>[]
>;
export type AnimatedStyleProp = AnimatedStyle | false | null | undefined | readonly AnimatedStyleProp[];
type AnimatedProps<P> = { [K in keyof P]: K extends 'style' ? P[K] | AnimatedStyleProp : P[K] };
export type TimingConfig = {
  toValue: number;
  duration?: number;
  easing?: EasingFunction;
  delay?: number;
  useNativeDriver?: false;
};
export type SpringConfig = {
  toValue: number;
  stiffness?: number;
  damping?: number;
  mass?: number;
  tension?: number;
  friction?: number;
  bounciness?: number;
  speed?: number;
  velocity?: number;
  overshootClamping?: boolean;
  restDisplacementThreshold?: number;
  restSpeedThreshold?: number;
  delay?: number;
  useNativeDriver?: false;
};
export const Animated: {
  Value: new (initial: number) => AnimatedValueNode;
  ValueXY: new (initial?: { x?: number; y?: number }) => AnimatedValueXYNode;
  timing(value: AnimatedValueNode, config: TimingConfig): CompositeAnimation;
  spring(value: AnimatedValueNode, config: SpringConfig): CompositeAnimation;
  decay(
    value: AnimatedValueNode,
    config: { velocity: number; deceleration?: number; useNativeDriver?: false },
  ): CompositeAnimation;
  sequence(animations: CompositeAnimation[]): CompositeAnimation;
  parallel(animations: CompositeAnimation[], options?: { stopTogether?: boolean }): CompositeAnimation;
  stagger(time: number, animations: CompositeAnimation[]): CompositeAnimation;
  delay(time: number): CompositeAnimation;
  loop(
    animation: CompositeAnimation,
    options?: { iterations?: number; resetBeforeIteration?: boolean },
  ): CompositeAnimation;
  add(a: unknown, b: unknown): AnimatedNode;
  subtract(a: unknown, b: unknown): AnimatedNode;
  multiply(a: unknown, b: unknown): AnimatedNode;
  divide(a: unknown, b: unknown): AnimatedNode;
  modulo(a: unknown, b: unknown): AnimatedNode;
  /** Adds the input's change since the previous evaluation and clamps the result. */
  diffClamp(input: unknown, min: number, max: number): AnimatedNode<number>;
  event(
    mapping: readonly unknown[],
    config?: { listener?: (...args: unknown[]) => void; useNativeDriver?: boolean },
  ): (...args: unknown[]) => void;
  createAnimatedComponent<P>(component: ComponentType<P>): ComponentType<AnimatedProps<P>>;
  View: ComponentType<AnimatedProps<ViewProps>>;
  Text: ComponentType<AnimatedProps<TextProps>>;
  Image: ComponentType<AnimatedProps<ImageProps>>;
  ScrollView: ComponentType<AnimatedProps<ScrollViewProps>>;
  useAnimatedValue(initial: number): AnimatedValueNode;
};
export function useAnimatedValue(initial: number): AnimatedValueNode;

export const Platform: {
  OS: 'weapp';
  select<T>(options: { weapp?: T; native?: T; default?: T; ios?: T; android?: T; web?: T }): T | undefined;
  Version: string;
  isPad: false;
  isTV: false;
  isTesting: false;
  isDisableAnimations: false;
  constants: { reactNativeVersion: { major: number; minor: number; patch: number }; systemName: 'weapp' };
};

export namespace Image {
  export function resolveAssetSource(
    source: ImageSource | readonly ImageSource[] | string | number,
  ): ImageSource & { scale: number };
  export function getSize(uri: string): Promise<{ width: number; height: number }>;
  export function getSize(
    uri: string,
    success: (width: number, height: number) => void,
    failure?: (error: Error) => void,
  ): void;
  export function getSizeWithHeaders(
    uri: string,
    headers: Record<string, string>,
  ): Promise<{ width: number; height: number }>;
  export function getSizeWithHeaders(
    uri: string,
    headers: Record<string, string>,
    success: (width: number, height: number) => void,
    failure?: (error: Error) => void,
  ): void;
  export function prefetch(uri: string): Promise<boolean>;
  export function queryCache(): Promise<Record<string, unknown>>;
  export function abortPrefetch(): void;
}

export const Linking: {
  openURL(url: string): Promise<void>;
  canOpenURL(url: string): Promise<boolean>;
  getInitialURL(): Promise<string | null>;
  addEventListener(type: 'url', listener: (event: { url: string }) => void): { remove(): void };
  openSettings(): Promise<void>;
};
export const Share: {
  sharedAction: 'sharedAction';
  dismissedAction: 'dismissedAction';
  share(content: { message?: string; url?: string; title?: string }): Promise<{ action: 'sharedAction' }>;
};
export function processColor(color: unknown): number | null | undefined;
export function PlatformColor(...names: string[]): { semantic: string[] };
export const AppRegistry: {
  registerComponent(name: string, getter: () => ComponentType<Record<string, unknown>>): string;
  getAppKeys(): string[];
  runApplication(): void;
  unmountApplicationComponentAtRootTag(): void;
};
export const NativeModules: Record<string, unknown>;
export const LogBox: { ignoreLogs(): void; ignoreAllLogs(): void; install(): void; uninstall(): void };
export const UIManager: { measure(): void; measureInWindow(): void; setLayoutAnimationEnabledExperimental(): void };
export function findNodeHandle(component: unknown): null;
export const I18nManager: {
  isRTL: false;
  doLeftAndRightSwapInRTL: false;
  allowRTL(): void;
  forceRTL(): void;
  swapLeftAndRightInRTL(): void;
  getConstants(): { isRTL: false; doLeftAndRightSwapInRTL: false };
};
export const AccessibilityInfo: {
  isReduceMotionEnabled(): Promise<boolean>;
  isScreenReaderEnabled(): Promise<boolean>;
  isBoldTextEnabled(): Promise<boolean>;
  isGrayscaleEnabled(): Promise<boolean>;
  isInvertColorsEnabled(): Promise<boolean>;
  isReduceTransparencyEnabled(): Promise<boolean>;
  addEventListener(type: string, listener: (value: boolean) => void): { remove(): void };
  announceForAccessibility(message: string): void;
  setAccessibilityFocus(tag: number): void;
};
export const BackHandler: {
  addEventListener(type: 'hardwareBackPress', listener: () => boolean | undefined): { remove(): void };
  exitApp(): void;
  removeEventListener(): void;
};
export const InteractionManager: {
  runAfterInteractions<T>(task: () => T): {
    then<U>(resolve: (value: T) => U): Promise<U>;
    done(resolve: (value: T) => unknown): Promise<unknown>;
    cancel(): void;
  };
  createInteractionHandle(): number;
  clearInteractionHandle(handle: number): void;
};
export const LayoutAnimation: {
  configureNext(config: unknown, onAnimationDidEnd?: () => void): void;
  create(duration: number, type: string, property?: string): { duration: number; type: string; property?: string };
  Presets: Record<'easeInEaseOut' | 'linear' | 'spring', unknown>;
  Types: Record<'spring' | 'linear' | 'easeInEaseOut', string>;
  Properties: Record<'opacity' | 'scaleX' | 'scaleY' | 'scaleXY', string>;
  easeInEaseOut(): void;
  linear(): void;
  spring(): void;
};
export const PermissionsAndroid: {
  PERMISSIONS: Record<string, string>;
  RESULTS: { GRANTED: 'granted'; DENIED: 'denied'; NEVER_ASK_AGAIN: 'never_ask_again' };
  request(permission: string): Promise<'granted'>;
  check(permission: string): Promise<boolean>;
  requestMultiple(permissions: string[]): Promise<Record<string, string>>;
};
export const ActionSheetIOS: {
  showActionSheetWithOptions(
    options: { options: string[]; title?: string; cancelButtonIndex?: number },
    callback: (index: number) => void,
  ): void;
};
export class NativeEventEmitter {
  addListener(type: string, listener: (...args: unknown[]) => void): { remove(): void };
  emit(type: string, ...args: unknown[]): void;
  removeAllListeners(type: string): void;
}
export const DeviceEventEmitter: NativeEventEmitter;
export const TurboModuleRegistry: {
  get(name: string): null;
  getEnforcing(name: string): never;
};
export function requireNativeComponent<T = ViewProps>(name: string): ComponentType<T>;
export function codegenNativeComponent<T = ViewProps>(name: string): ComponentType<T>;
export const DevSettings: { addMenuItem(title: string, handler?: () => void): void; reload(): void };
export const Settings: {
  get(key: string): null;
  set(values: Record<string, unknown>): void;
  watchKeys(keys: string[], callback: () => void): number;
  clearWatch(id: number): void;
};
export function unstable_batchedUpdates<T, A>(callback: (argument: A) => T, argument: A): T;
