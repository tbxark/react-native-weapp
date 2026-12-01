import type { ComponentType, ReactElement, ReactNode, Ref } from 'react';

export type Style = Record<string, string | number | null | undefined | readonly Record<string, string | number>[]>;
export type StyleProp = Style | false | null | undefined | readonly StyleProp[];

export interface LayoutRectangle { x: number; y: number; width: number; height: number }
export type LayoutEvent = NativeEvent<{ layout: LayoutRectangle }>;
export interface ViewProps {
  children?: ReactNode;
  style?: StyleProp;
  testID?: string;
  nativeID?: string;
  pointerEvents?: 'none' | 'auto' | 'box-none' | 'box-only';
  onLayout?: (event: LayoutEvent) => void;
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

export interface ScrollViewProps extends ViewProps {
  contentContainerStyle?: StyleProp;
  horizontal?: boolean;
  scrollEnabled?: boolean;
  contentOffset?: { x: number; y: number };
  onScroll?: (event: NativeEvent<{ contentOffset: { x: number; y: number }; contentSize: { width?: number; height?: number } }>) => void;
  onEndReached?: (info: { distanceFromEnd: number }) => void;
  lowerThreshold?: number;
  refreshControl?: ReactElement<RefreshControlProps>;
  showsVerticalScrollIndicator?: boolean;
  showsHorizontalScrollIndicator?: boolean;
  bounces?: boolean;
  pagingEnabled?: boolean;
  ref?: Ref<ScrollViewHandle>;
}

export function View(props: ViewProps): ReactElement;
export function Text(props: TextProps): ReactElement;
export function Pressable(props: PressableProps): ReactElement;
export function ScrollView(props: ScrollViewProps): ReactElement;
export function RefreshControl(props: RefreshControlProps): null;

export interface ImageSource { uri: string; width?: number; height?: number }
export interface ImageProps extends Omit<ViewProps, 'children'> {
  source?: ImageSource | readonly ImageSource[] | string | number;
  src?: string;
  resizeMode?: 'cover' | 'contain' | 'stretch' | 'center' | 'repeat';
  loading?: 'eager' | 'lazy';
  onLoadStart?: () => void;
  onLoad?: (event: NativeEvent<{ source: ImageSource }>) => void;
  onError?: (event: NativeEvent<{ error: string }>) => void;
  onLoadEnd?: () => void;
}
export function Image(props: ImageProps): ReactElement;
export function ImageBackground(props: ImageProps & { children?: ReactNode; imageStyle?: StyleProp }): ReactElement;

export interface TextInputHandle { focus(): void; blur(): void; clear(): void }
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
  onChangeText?: (text: string) => void;
  onChange?: (event: TextInputEvent) => void;
  onFocus?: (event: TextInputEvent) => void;
  onBlur?: (event: TextInputEvent) => void;
  onSubmitEditing?: (event: TextInputEvent) => void;
  onEndEditing?: (event: TextInputEvent) => void;
  onKeyboardHeightChange?: (event: NativeEvent<{ height: number; duration?: number }>) => void;
  ref?: Ref<TextInputHandle>;
}
export function TextInput(props: TextInputProps): ReactElement;
export function Switch(props: Omit<ViewProps, 'children'> & { value?: boolean; disabled?: boolean;
  trackColor?: { true?: string; false?: string }; onValueChange?: (value: boolean) => void;
  onChange?: (event: NativeEvent<{ value: boolean }>) => void }): ReactElement;
export function Button(props: { title: string; color?: string; disabled?: boolean; testID?: string; onPress?: (event: PressEvent) => void }): ReactElement;
export function ActivityIndicator(props: Omit<ViewProps, 'children'> & { animating?: boolean; hidesWhenStopped?: boolean;
  color?: string; size?: 'small' | 'large' | number }): ReactElement | null;
export function ProgressBarAndroid(props: Omit<ViewProps, 'children'> & { progress?: number; indeterminate?: boolean; color?: string }): ReactElement;

export function TouchableOpacity(props: Omit<PressableProps, 'style' | 'children'> & { activeOpacity?: number; style?: StyleProp; children?: ReactNode }): ReactElement;
export function TouchableHighlight(props: Parameters<typeof TouchableOpacity>[0] & { underlayColor?: string }): ReactElement;
export function TouchableNativeFeedback(props: Parameters<typeof TouchableHighlight>[0] & { background?: { color?: string } }): ReactElement;
export namespace TouchableNativeFeedback {
  function Ripple(color: string, borderless?: boolean, radius?: number): { color: string };
  function SelectableBackground(): { color?: string };
  function SelectableBackgroundBorderless(): { color?: string };
  function canUseNativeForeground(): boolean;
}
export const TouchableWithoutFeedback: typeof Pressable;

export interface ViewToken<T> { item: T; key: string; index: number; isViewable: boolean; section?: unknown }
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
  scrollToItem<T = unknown>(options: { item: T; animated?: boolean }): void;
  recordInteraction(): void;
  flashScrollIndicators(): void;
  getScrollableNode(): null;
}
export interface ListProps extends Omit<ScrollViewProps, 'children'> {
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
  viewabilityConfigCallbackPairs?: { viewabilityConfig?: ViewabilityConfig; onViewableItemsChanged?: ListProps['onViewableItemsChanged'] }[];
  initialScrollIndex?: number;
  scrollEventThrottle?: number;
  ref?: Ref<ListHandle>;
}
export interface ItemInfo<T> {
  item: T;
  index: number;
  separators: { highlight(): void; unhighlight(): void; updateProps(select: 'leading' | 'trailing', props: object): void };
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
export function VirtualizedList<T, Data>(props: Omit<FlatListProps<T>, 'data'> & {
  data: Data; getItem: (data: Data, index: number) => T; getItemCount: (data: Data) => number;
}): ReactElement;
export interface Section<T> {
  key?: string;
  data: readonly T[];
  renderItem?: (info: ItemInfo<T> & { section: Section<T> }) => ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  ItemSeparatorComponent?: ComponentType<{ section: Section<T>; leadingItem: T }>;
}
export function SectionList<T, S extends Section<T> = Section<T>>(props: ListProps & {
  sections: readonly S[];
  renderItem?: (info: ItemInfo<T> & { section: S }) => ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  renderSectionHeader?: (info: { section: S }) => ReactNode;
  renderSectionFooter?: (info: { section: S }) => ReactNode;
  ItemSeparatorComponent?: ComponentType<{ section: S; leadingItem: T }>;
  SectionSeparatorComponent?: ComponentType<{ section: S }>;
}): ReactElement;
export const VirtualizedSectionList: typeof SectionList;

export function Modal(props: ViewProps & { visible?: boolean; transparent?: boolean; onRequestClose?: () => void;
  onShow?: () => void; onDismiss?: () => void }): ReactElement | null;
export function DrawerLayoutAndroid(props: ViewProps & { renderNavigationView?: () => ReactNode; drawerWidth?: number;
  drawerPosition?: 'left' | 'right'; drawerBackgroundColor?: string; drawerLockMode?: 'unlocked' | 'locked-closed' | 'locked-open';
  onDrawerOpen?: () => void; onDrawerClose?: () => void; ref?: Ref<{ openDrawer(): void; closeDrawer(): void }> }): ReactElement;
export function SafeAreaView(props: ViewProps): ReactElement;
export function KeyboardAvoidingView(props: ViewProps & { behavior?: 'padding' | 'position' | 'height'; enabled?: boolean;
  keyboardVerticalOffset?: number; contentContainerStyle?: StyleProp }): ReactElement;
export function InputAccessoryView(props: ViewProps & { backgroundColor?: string }): ReactElement;
export type StatusBarStyle = 'default' | 'light-content' | 'dark-content';
export function StatusBar(props: { backgroundColor?: string; barStyle?: StatusBarStyle }): null;
export namespace StatusBar {
  function setBackgroundColor(color: string): void;
  function setBarStyle(style: StatusBarStyle): void;
}

export function experimental_LayoutConformance(props: { mode?: 'strict' | 'compatibility'; children?: ReactNode }): ReactNode;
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
export function unstable_createVirtualCollectionView(Layout: ComponentType<ViewProps & { spacer?: ReactNode }>, generator?: unknown): typeof unstable_VirtualColumn;

export const StyleSheet: {
  create<T extends Record<string, Style>>(styles: T): T;
  flatten(style: StyleProp): Style | undefined;
  compose(first: StyleProp, second: StyleProp): StyleProp;
  absoluteFill: Style;
  hairlineWidth: number;
};

export interface DimensionValue { width: number; height: number; scale: number; fontScale: number }
export const Dimensions: {
  get(kind: 'window' | 'screen'): DimensionValue;
  addEventListener(type: 'change', callback: (value: { window: DimensionValue; screen: DimensionValue }) => void): { remove(): void };
};
export function useWindowDimensions(): DimensionValue;
export const PixelRatio: {
  get(): number;
  getFontScale(): number;
  getPixelSizeForLayoutSize(value: number): number;
  roundToNearestPixel(value: number): number;
};
export interface AlertButton { text?: string; onPress?: () => void; style?: 'cancel' | 'default' | 'destructive' }
export const Alert: { alert(title: string, message?: string, buttons?: AlertButton[], options?: { onDismiss?: () => void }): void };
export const Keyboard: {
  dismiss(): void;
  addListener(type: 'keyboardDidShow' | 'keyboardDidHide' | 'keyboardWillShow' | 'keyboardWillHide', callback: (event?: { endCoordinates: { height: number } }) => void): { remove(): void };
  removeAllListeners(): void;
};
export const Appearance: {
  getColorScheme(): 'light' | 'dark';
  addChangeListener(callback: (value: { colorScheme: 'light' | 'dark' }) => void): { remove(): void };
};
export function useColorScheme(): 'light' | 'dark';
export const Vibration: { vibrate(pattern?: number | number[]): void; cancel(): void };
export const ToastAndroid: {
  SHORT: 0; LONG: 1;
  show(message: string, duration?: number): void;
  showWithGravity(message: string, duration?: number, gravity?: number): void;
  showWithGravityAndOffset(message: string, duration?: number, gravity?: number, xOffset?: number, yOffset?: number): void;
};
export const AppState: {
  currentState: 'active' | 'background';
  addEventListener(type: 'change', callback: (state: 'active' | 'background') => void): { remove(): void };
};

export type EasingFunction = (value: number) => number;
export const Easing: {
  linear: EasingFunction; ease: EasingFunction; quad: EasingFunction; cubic: EasingFunction;
  poly(n: number): EasingFunction; sin: EasingFunction; circle: EasingFunction; exp: EasingFunction;
  elastic(bounciness?: number): EasingFunction; back(s?: number): EasingFunction; bounce: EasingFunction;
  bezier(x1: number, y1: number, x2: number, y2: number): EasingFunction;
  in(easing: EasingFunction): EasingFunction; out(easing: EasingFunction): EasingFunction; inOut(easing: EasingFunction): EasingFunction;
  step0: EasingFunction; step1: EasingFunction;
};
export interface AnimatedNode {
  addListener(callback: (value: { value: unknown }) => void): string;
  removeListener(id: string): void;
  removeAllListeners(): void;
  getValue(): unknown;
  interpolate(config: { inputRange: number[]; outputRange: unknown[]; extrapolate?: 'extend' | 'clamp' | 'identity'; extrapolateLeft?: 'extend' | 'clamp' | 'identity'; extrapolateRight?: 'extend' | 'clamp' | 'identity' }): AnimatedNode;
}
export interface AnimatedValueNode extends AnimatedNode {
  setValue(value: number): void;
  getValue(): number;
  __getValue(): number;
  setOffset(value: number): void;
  flattenOffset(): void;
  stopAnimation(callback?: (value: number) => void): void;
  resetAnimation(callback?: (value: number) => void): void;
}
export interface AnimatedValueXYNode {
  x: AnimatedValueNode; y: AnimatedValueNode;
  setValue(value: { x?: number; y?: number }): void;
  getLayout(): { left: AnimatedValueNode; top: AnimatedValueNode };
  getTranslateTransform(): [{ translateX: AnimatedValueNode }, { translateY: AnimatedValueNode }];
}
export interface CompositeAnimation { start(callback?: (result: { finished: boolean }) => void): void; stop(): void; reset(): void }
export type TimingConfig = { toValue: number; duration?: number; easing?: EasingFunction; delay?: number };
export type SpringConfig = { toValue: number; stiffness?: number; damping?: number; mass?: number; tension?: number; friction?: number; bounciness?: number; speed?: number; velocity?: number; overshootClamping?: boolean; restDisplacementThreshold?: number; restSpeedThreshold?: number; delay?: number };
export const Animated: {
  Value: new (initial: number) => AnimatedValueNode;
  ValueXY: new (initial?: { x?: number; y?: number }) => AnimatedValueXYNode;
  timing(value: AnimatedValueNode, config: TimingConfig): CompositeAnimation;
  spring(value: AnimatedValueNode, config: SpringConfig): CompositeAnimation;
  decay(value: AnimatedValueNode, config: { velocity: number; deceleration?: number }): CompositeAnimation;
  sequence(animations: CompositeAnimation[]): CompositeAnimation;
  parallel(animations: CompositeAnimation[], options?: { stopTogether?: boolean }): CompositeAnimation;
  stagger(time: number, animations: CompositeAnimation[]): CompositeAnimation;
  delay(time: number): CompositeAnimation;
  loop(animation: CompositeAnimation, options?: { iterations?: number; resetBeforeIteration?: boolean }): CompositeAnimation;
  add(a: unknown, b: unknown): AnimatedNode;
  subtract(a: unknown, b: unknown): AnimatedNode;
  multiply(a: unknown, b: unknown): AnimatedNode;
  divide(a: unknown, b: unknown): AnimatedNode;
  modulo(a: unknown, b: unknown): AnimatedNode;
  diffClamp(input: unknown, min: number, max: number): AnimatedNode;
  event(mapping: unknown[], config?: { listener?: (...args: unknown[]) => void; useNativeDriver?: boolean }): (...args: unknown[]) => void;
  createAnimatedComponent<T>(component: T): T;
  View: ComponentType<ViewProps>;
  Text: ComponentType<TextProps>;
  Image: ComponentType<ImageProps>;
  ScrollView: ComponentType<ScrollViewProps>;
  useAnimatedValue(initial: number): AnimatedValueNode;
};
export function useAnimatedValue(initial: number): AnimatedValueNode;

export const Platform: {
  OS: 'weapp';
  select<T>(options: { weapp?: T; native?: T; default?: T; ios?: T; android?: T; web?: T }): T | undefined;
};
