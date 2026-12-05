import { createElement, isValidElement, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, toMiniStyle } from './styles.js';
import { transferStaticIsland } from '@react-native-weapp/runtime/runtime/static-islands';

function pointerStyle(pointerEvents: any) {
  if (!pointerEvents || pointerEvents === 'auto') return undefined;
  return { pointerEvents: pointerEvents === 'box-only' ? 'auto' : 'none' };
}

export function nativeEvent(event: any, detail: any = event.detail ?? {}) {
  let propagationStopped = false;
  let defaultPrevented = false;
  const target = event.currentTarget?.dataset?.nodeId;
  return {
    type: event.type,
    timeStamp: event.timeStamp,
    nativeEvent: detail,
    target,
    currentTarget: target,
    bubbles: false,
    cancelable: true,
    persist() {},
    isPropagationStopped: () => propagationStopped,
    isDefaultPrevented: () => defaultPrevented,
    stopPropagation() {
      propagationStopped = true;
    },
    preventDefault() {
      defaultPrevented = true;
    },
  };
}

function pressEvent(event: any) {
  const touch = event.changedTouches?.[0];
  return nativeEvent(event, { pageX: touch?.pageX ?? event.detail?.x, pageY: touch?.pageY ?? event.detail?.y });
}

export function View(props: any) {
  const { children, style, testID, nativeID, pointerEvents, onLayout, keyedChildren, isolate, anim, onAnimEnd } = props;
  const pointer = pointerStyle(pointerEvents);
  return transferStaticIsland(
    props,
    createElement(
      'view',
      {
        baseClass: 'rnw-view',
        style: toMiniStyle(pointer ? [style, pointer] : style),
        testID: testID ?? nativeID,
        pointerEvents,
        onLayout,
        keyedChildren,
        ...(isolate ? { isolate: true } : undefined),
        ...(anim !== undefined && { anim }),
        ...(onAnimEnd !== undefined && { onAnimEnd }),
      },
      children,
    ),
  );
}

export function Text({
  children,
  style,
  testID,
  nativeID,
  selectable,
  numberOfLines,
  onPress,
  onLongPress,
  pointerEvents,
  onLayout,
  anim,
  onAnimEnd,
}: any) {
  const skyline = typeof __RN_WEAPP_EXPERIMENTAL_SKYLINE__ !== 'undefined' && __RN_WEAPP_EXPERIMENTAL_SKYLINE__;
  const lines =
    !skyline && numberOfLines > 0
      ? { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: numberOfLines, overflow: 'hidden' }
      : null;
  const attrs: Record<string, any> = {};
  if (selectable) attrs['user-select'] = true;
  if (skyline && numberOfLines > 0) {
    attrs['max-lines'] = numberOfLines;
    attrs.overflow = 'ellipsis';
  }
  return createElement(
    'text',
    {
      style: toMiniStyle([style, lines, pointerStyle(pointerEvents)]),
      testID: testID ?? nativeID,
      pointerEvents,
      attributes: Object.keys(attrs).length ? attrs : undefined,
      onLayout,
      ...(anim !== undefined && { anim }),
      ...(onAnimEnd !== undefined && { onAnimEnd }),
      events:
        onPress || onLongPress
          ? {
              tap: onPress && ((event: any) => onPress(pressEvent(event))),
              longpress: onLongPress && ((event: any) => onLongPress(pressEvent(event))),
            }
          : undefined,
    },
    children,
  );
}

export function Pressable({
  children,
  style,
  testID,
  nativeID,
  disabled,
  onPress,
  onLongPress,
  onPressIn,
  onPressOut,
  pointerEvents,
  onLayout,
}: any) {
  const [pressed, setPressed] = useState(false);
  const state = { pressed: pressed && !disabled };
  const track = typeof style === 'function' || typeof children === 'function' || onPressIn || onPressOut;
  const release = (event: any) => {
    setPressed(false);
    onPressOut?.(pressEvent(event));
  };
  const events = disabled
    ? undefined
    : {
        tap: onPress && ((event: any) => onPress(pressEvent(event))),
        longpress: onLongPress && ((event: any) => onLongPress(pressEvent(event))),
        touchstart:
          track &&
          ((event: any) => {
            setPressed(true);
            onPressIn?.(pressEvent(event));
          }),
        touchend: track && release,
        touchcancel: track && release,
      };
  const resolvedStyle = typeof style === 'function' ? style(state) : style;
  const pointer = pointerStyle(pointerEvents);
  return createElement(
    'view',
    {
      baseClass: 'rnw-view',
      style: toMiniStyle(pointer ? [resolvedStyle, pointer] : resolvedStyle),
      testID: testID ?? nativeID,
      pointerEvents,
      events,
      onLayout,
    },
    typeof children === 'function' ? children(state) : children,
  );
}

export function RefreshControl() {
  // ScrollView maps this element's props to its native refresher.
  return null;
}

export function ScrollView({
  children,
  style,
  testID,
  nativeID,
  contentContainerStyle,
  horizontal = false,
  scrollEnabled = true,
  contentOffset,
  onScroll,
  onEndReached,
  lowerThreshold,
  refreshControl,
  ref,
  onLayout,
  showsVerticalScrollIndicator,
  showsHorizontalScrollIndicator,
  bounces,
  pagingEnabled,
  scrollIntoView,
  scrollAnchoring,
  enableBackToTop,
  maintainVisibleContentPosition,
  onScrollBeginDrag,
  onScrollEndDrag,
  keyedChildren,
  isolate,
  anim,
  onAnimEnd,
}: any) {
  const [position, setPosition] = useState<any>(null);
  const offset = position ?? contentOffset;
  const sent = useRef<any>(undefined);
  sent.current = horizontal ? (offset?.x ?? 0) : (offset?.y ?? 0);
  // The native view reacts only to changes of the active axis, including its
  // initial value. Nudge a matching request so it crosses the data boundary.
  const request = (x: any, y: any, animated: any) => {
    if (sent.current === (horizontal ? x : y)) {
      if (horizontal) x += 0.01;
      else y += 0.01;
    }
    setPosition({ x, y, animated });
  };
  useImperativeHandle(
    ref,
    () => ({
      scrollTo({ x = 0, y = 0, animated = true }: any = {}) {
        request(x, y, animated);
      },
      scrollToEnd({ animated = true }: any = {}) {
        request(10_000_000, 10_000_000, animated);
      },
    }),
    [horizontal],
  );

  const refresh: any =
    isValidElement(refreshControl) && (refreshControl as any).type === RefreshControl
      ? (refreshControl as any).props
      : {};
  const wrapsContent = horizontal || contentContainerStyle != null;
  const content = wrapsContent
    ? createElement(
        View,
        {
          style: [horizontal && { flexDirection: 'row', alignSelf: 'flex-start' }, contentContainerStyle],
          keyedChildren,
        },
        children,
      )
    : children;
  return createElement(
    'scroll-view',
    {
      baseClass: 'rnw-scroll',
      style: toMiniStyle(style),
      testID: testID ?? nativeID,
      keyedChildren: !wrapsContent && keyedChildren,
      ...(isolate ? { isolate: true } : undefined),
      ...(anim !== undefined && { anim }),
      ...(onAnimEnd !== undefined && { onAnimEnd }),
      attributes: {
        'enable-flex': true,
        'scroll-x': horizontal && scrollEnabled,
        'scroll-y': !horizontal && scrollEnabled,
        'scroll-top': !horizontal ? (offset?.y ?? 0) : 0,
        'scroll-left': horizontal ? (offset?.x ?? 0) : 0,
        'scroll-into-view': scrollIntoView,
        'scroll-with-animation': position?.animated ?? false,
        'scroll-anchoring': scrollAnchoring ?? (maintainVisibleContentPosition != null ? true : undefined),
        'enable-back-to-top': enableBackToTop,
        'lower-threshold': lowerThreshold ?? 50,
        'refresher-enabled': !horizontal && typeof refresh.onRefresh === 'function',
        'refresher-triggered': Boolean(refresh.refreshing),
        'refresher-background': refresh.progressBackgroundColor ?? '#fff',
        'refresher-default-style': refresh.tintColor === '#fff' || refresh.tintColor === 'white' ? 'white' : 'black',
        enhanced:
          showsVerticalScrollIndicator !== undefined ||
          showsHorizontalScrollIndicator !== undefined ||
          bounces !== undefined ||
          pagingEnabled !== undefined ||
          scrollAnchoring !== undefined ||
          maintainVisibleContentPosition != null
            ? true
            : undefined,
        'show-scrollbar':
          showsVerticalScrollIndicator === false || showsHorizontalScrollIndicator === false ? false : undefined,
        bounces,
        'paging-enabled': pagingEnabled === true ? true : undefined,
      },
      onLayout,
      events: {
        scroll:
          onScroll &&
          ((event: any) => {
            const { scrollLeft = 0, scrollTop = 0, scrollWidth, scrollHeight } = event.detail ?? {};
            onScroll(
              nativeEvent(event, {
                contentOffset: { x: scrollLeft, y: scrollTop },
                contentSize: { width: scrollWidth, height: scrollHeight },
              }),
            );
          }),
        scrolltolower: onEndReached && (() => onEndReached({ distanceFromEnd: 0 })),
        refresherrefresh: refresh.onRefresh,
        dragstart: onScrollBeginDrag && ((event: any) => onScrollBeginDrag(nativeEvent(event))),
        dragend: onScrollEndDrag && ((event: any) => onScrollEndDrag(nativeEvent(event))),
      },
    },
    content,
  );
}

const imageModes: Record<string, string> = {
  cover: 'aspectFill',
  contain: 'aspectFit',
  stretch: 'scaleToFill',
  center: 'center',
  widthFix: 'widthFix',
  heightFix: 'heightFix',
};

function imageSource(source: any) {
  const first = Array.isArray(source) ? source[0] : source;
  if (typeof first === 'string') return { uri: first };
  if (typeof first === 'number')
    throw new Error('React Native numeric asset IDs cannot be used in WeChat. Import the image in the WeChat build.');
  return first ?? {};
}

export function Image({
  source,
  src,
  style,
  testID,
  nativeID,
  resizeMode,
  loading,
  webp,
  showMenuByLongpress,
  fadeIn,
  pointerEvents,
  onLoadStart,
  onLoad,
  onError,
  onLoadEnd,
  onLayout,
  anim,
  onAnimEnd,
}: any) {
  const { uri, width, height } = imageSource(src ?? source);
  const mode = resizeMode || StyleSheet.flatten(style)?.resizeMode || 'cover';
  useEffect(() => {
    if (uri) onLoadStart?.();
  }, [uri]);
  return createElement('image', {
    style: toMiniStyle([style, pointerStyle(pointerEvents)], { width, height }),
    testID: testID ?? nativeID,
    pointerEvents,
    attributes: {
      src: uri ?? '',
      mode: imageModes[mode] ?? 'aspectFill',
      'lazy-load': loading === 'lazy',
      ...(webp === true ? { webp: true } : undefined),
      ...(showMenuByLongpress === true ? { 'show-menu-by-longpress': true } : undefined),
      ...(fadeIn === true ? { 'fade-in': true } : undefined),
    },
    onLayout,
    ...(anim !== undefined && { anim }),
    ...(onAnimEnd !== undefined && { onAnimEnd }),
    events: {
      load(event: any) {
        onLoad?.(nativeEvent(event, { source: { uri, ...event.detail } }));
        onLoadEnd?.();
      },
      error(event: any) {
        onError?.(nativeEvent(event, { error: event.detail?.errMsg ?? 'Image load failed' }));
        onLoadEnd?.();
      },
    },
  });
}

export function ImageBackground({ children, style, imageStyle, testID, ...image }: any) {
  return createElement(
    View,
    { style, testID },
    createElement(Image, {
      ...image,
      style: [{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }, imageStyle],
    }),
    children,
  );
}

const inputTypes: Record<string, string> = {
  numeric: 'digit',
  decimal: 'digit',
  'decimal-pad': 'digit',
  'number-pad': 'number',
  'phone-pad': 'number',
  tel: 'number',
  nickname: 'nickname',
};
const confirmTypes: Record<string, string> = { done: 'done', next: 'next', go: 'go', search: 'search', send: 'send' };

export function TextInput({
  value,
  defaultValue = '',
  style,
  testID,
  nativeID,
  multiline,
  editable = true,
  readOnly,
  placeholder = '',
  placeholderTextColor,
  secureTextEntry,
  keyboardType,
  inputMode,
  returnKeyType,
  enterKeyHint,
  maxLength,
  autoFocus = false,
  cursorColor,
  selectionColor,
  selection,
  holdKeyboard,
  alwaysEmbed,
  autoHeight,
  blurOnSubmit,
  submitBehavior,
  onChange,
  onChangeText,
  onFocus,
  onBlur,
  onSubmitEditing,
  onEndEditing,
  onKeyboardHeightChange,
  onNicknameReview,
  ref,
  onLayout,
}: any) {
  const [local, setLocal] = useState(defaultValue);
  const [focus, setFocus] = useState(autoFocus);
  const controlled = value !== undefined;
  const textEvent = (event: any) =>
    nativeEvent(event, { text: event.detail?.value ?? '', target: event.currentTarget?.dataset?.nodeId });
  useImperativeHandle(
    ref,
    () => ({
      focus: () => setFocus(true),
      blur: () => setFocus(false),
      clear: () => {
        if (!controlled) setLocal('');
        onChangeText?.('');
      },
    }),
    [controlled, onChangeText],
  );

  const cursor =
    selection && (selection.end === undefined || selection.start === selection.end) ? selection.start : undefined;
  const selectionStart =
    selection && selection.end !== undefined && selection.start !== selection.end ? selection.start : undefined;
  const selectionEnd =
    selection && selection.end !== undefined && selection.start !== selection.end ? selection.end : undefined;
  const resolvedCursorColor = cursorColor ?? selectionColor;

  return createElement(multiline ? 'textarea' : 'input', {
    style: toMiniStyle(style),
    testID: testID ?? nativeID,
    controlled,
    attributes: {
      value: controlled ? value : local,
      placeholder,
      'placeholder-style': toMiniStyle({ color: placeholderTextColor }),
      disabled: !editable || Boolean(readOnly),
      maxlength: maxLength ?? -1,
      focus,
      'confirm-type': confirmTypes[enterKeyHint ?? returnKeyType] ?? 'done',
      'adjust-position': true,
      // Keep the keyboard open after the return key (RN: blurOnSubmit={false}, submitBehavior="submit").
      'confirm-hold': blurOnSubmit === false || submitBehavior === 'submit',
      ...(holdKeyboard !== undefined && { 'hold-keyboard': holdKeyboard }),
      ...(resolvedCursorColor !== undefined && { 'cursor-color': resolvedCursorColor }),
      ...(cursor !== undefined && { cursor }),
      ...(selectionStart !== undefined && { 'selection-start': selectionStart }),
      ...(selectionEnd !== undefined && { 'selection-end': selectionEnd }),
      // The field's padding comes from its style, as in React Native.
      ...(multiline
        ? {
            'show-confirm-bar': false,
            'disable-default-padding': true,
            ...(autoHeight !== undefined && { 'auto-height': autoHeight }),
          }
        : {
            type: inputTypes[inputMode ?? keyboardType] ?? 'text',
            password: Boolean(secureTextEntry),
            ...(alwaysEmbed !== undefined && { 'always-embed': alwaysEmbed }),
          }),
    },
    events: {
      input(event: any) {
        const change = textEvent(event);
        if (!controlled) setLocal(change.nativeEvent.text);
        onChange?.(change);
        onChangeText?.(change.nativeEvent.text);
      },
      focus(event: any) {
        setFocus(true);
        onFocus?.(textEvent(event));
      },
      blur(event: any) {
        setFocus(false);
        const change = textEvent(event);
        onBlur?.(change);
        onEndEditing?.(change);
      },
      confirm: onSubmitEditing && ((event: any) => onSubmitEditing(textEvent(event))),
      keyboardheightchange: onKeyboardHeightChange && ((event: any) => onKeyboardHeightChange(nativeEvent(event))),
      nicknamereview:
        !multiline && onNicknameReview ? (event: any) => onNicknameReview(nativeEvent(event, event.detail)) : undefined,
    },
    onLayout,
  });
}

export function Switch({
  value = false,
  onValueChange,
  onChange,
  disabled = false,
  trackColor,
  style,
  testID,
  nativeID,
}: any) {
  return createElement('switch', {
    style: toMiniStyle(style),
    testID: testID ?? nativeID,
    attributes: { checked: value, disabled, color: trackColor?.true ?? '#07c160' },
    events: disabled
      ? undefined
      : {
          change(event: any) {
            const checked = Boolean(event.detail?.value);
            onChange?.(nativeEvent(event, { value: checked }));
            onValueChange?.(checked);
          },
        },
  });
}

export function Button({ title, onPress, disabled = false, color = '#1976d2', testID }: any) {
  return createElement(
    'button',
    {
      style: toMiniStyle({ backgroundColor: color, color: '#fff' }),
      testID,
      attributes: { disabled, 'hover-class': 'button-hover' },
      events: disabled || !onPress ? undefined : { tap: (event: any) => onPress(pressEvent(event)) },
    },
    title,
  );
}

export function ActivityIndicator({
  animating = true,
  hidesWhenStopped = true,
  color = '#1976d2',
  size = 'small',
  style,
  testID,
}: any) {
  if (!animating && hidesWhenStopped) return null;
  const diameter = typeof size === 'number' ? size : size === 'large' ? 36 : 20;
  return createElement(
    View,
    { style: [{ alignItems: 'center', justifyContent: 'center' }, style], testID },
    createElement(View, {
      style: {
        width: diameter,
        height: diameter,
        borderWidth: 2,
        borderColor: 'transparent',
        borderTopColor: color,
        borderRightColor: color,
        borderRadius: diameter / 2,
        boxSizing: 'border-box',
        animation: animating ? 'rn-weapp-spin 0.8s linear infinite' : undefined,
      },
    }),
  );
}

export function ProgressBarAndroid({ progress = 0, indeterminate = true, color = '#1976d2', style, testID }: any) {
  if (indeterminate) return createElement(ActivityIndicator, { color, style, testID });
  const percent = Math.max(0, Math.min(100, progress * 100));
  if (typeof __RN_WEAPP_EXPERIMENTAL_SKYLINE__ !== 'undefined' && __RN_WEAPP_EXPERIMENTAL_SKYLINE__) {
    return createElement(
      View,
      {
        testID,
        style: [{ height: 4, width: '100%', backgroundColor: '#ebebeb', overflow: 'hidden', borderRadius: 2 }, style],
      },
      createElement(View, { style: { height: '100%', width: `${percent}%`, backgroundColor: color } }),
    );
  }
  return createElement('progress', {
    style: toMiniStyle(style),
    testID,
    attributes: {
      percent,
      'stroke-width': 4,
      activeColor: color,
      backgroundColor: '#ebebeb',
      'show-info': false,
    },
  });
}

export function TouchableOpacity({ activeOpacity = 0.2, style, ...props }: any) {
  return createElement(Pressable, {
    ...props,
    style: ({ pressed }: any) => [style, pressed && { opacity: activeOpacity }],
  });
}

export function TouchableHighlight({ activeOpacity = 0.85, underlayColor = '#000', style, children, ...props }: any) {
  return createElement(
    Pressable,
    { ...props, style: ({ pressed }: any) => [style, pressed && { backgroundColor: underlayColor }] },
    (({ pressed }: any) => createElement(View, { style: pressed && { opacity: activeOpacity } }, children)) as any,
  );
}

export function TouchableNativeFeedback({ background, underlayColor, ...props }: any) {
  return createElement(TouchableHighlight, { ...props, underlayColor: underlayColor ?? background?.color });
}
(TouchableNativeFeedback as any).Ripple = (color: any) => ({ color });
(TouchableNativeFeedback as any).SelectableBackground = () => ({});
TouchableNativeFeedback.SelectableBackgroundBorderless = () => ({});
TouchableNativeFeedback.canUseNativeForeground = () => false;
export const TouchableWithoutFeedback = Pressable;
