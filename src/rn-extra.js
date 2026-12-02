import { createNativeComponent } from './native-component.js';
import { Image, View } from './primitives.js';

const wxAvailable = () => typeof wx !== 'undefined';

function clipboardText(text, toast = 'Link copied') {
  if (!wxAvailable() || typeof wx.setClipboardData !== 'function') return false;
  wx.setClipboardData({ data: text });
  wx.showToast?.({ title: toast, icon: 'none' });
  return true;
}

export const Linking = {
  openURL() {
    return Promise.reject(new Error('Linking.openURL is not supported on WeChat'));
  },
  canOpenURL: () => Promise.resolve(false),
  getInitialURL() {
    const path = wxAvailable() ? wx.getLaunchOptionsSync?.().path : undefined;
    return Promise.resolve(path ? `/${path}` : null);
  },
  addEventListener: () => ({ remove() {} }),
  openSettings() {
    if (!wxAvailable() || typeof wx.openSetting !== 'function') return Promise.resolve();
    return new Promise((resolve, reject) => wx.openSetting({ success: resolve, fail: reject }));
  },
};

export const Share = {
  sharedAction: 'sharedAction',
  dismissedAction: 'dismissedAction',
  share({ message = '', url, title } = {}) {
    const text = `${title ? `${title}\n` : ''}${message}${url ? ` ${url}` : ''}`;
    clipboardText(text, 'Content copied');
    return Promise.resolve({ action: Share.sharedAction });
  },
};

export function processColor(color) {
  if (color == null) return color;
  const value = String(color).trim().toLowerCase();
  const named = { black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255], gray: [128, 128, 128], transparent: [0, 0, 0, 0] };
  let rgba = named[value] ? [...named[value]] : undefined;
  if (rgba?.length === 3) rgba[3] = 1;
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(value);
  if (hex) {
    let raw = hex[1];
    if (raw.length === 3 || raw.length === 4) raw = [...raw].map((char) => char + char).join('');
    rgba = [0, 2, 4].map((index) => parseInt(raw.slice(index, index + 2), 16));
    rgba[3] = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1;
  }
  const rgb = /^rgba?\(\s*([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1].split(',').map((part) => Number(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) rgba = [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  if (!rgba) return undefined;
  const [red, green, blue] = rgba.map((part) => Math.max(0, Math.min(255, Math.round(part))));
  const alpha = Math.max(0, Math.min(255, Math.round((rgba[3] ?? 1) * 255)));
  return ((alpha << 24) | (red << 16) | (green << 8) | blue) >>> 0;
}

export function PlatformColor(...names) {
  return { semantic: names };
}

const registry = new Map();
export const AppRegistry = {
  registerComponent(name, getter) {
    registry.set(name, getter);
    return name;
  },
  getAppKeys: () => [...registry.keys()],
  runApplication() {},
  unmountApplicationComponentAtRootTag() {},
};

export const NativeModules = {};
export const LogBox = { ignoreLogs() {}, ignoreAllLogs() {}, install() {}, uninstall() {} };
export const UIManager = { measure() {}, measureInWindow() {}, setLayoutAnimationEnabledExperimental() {} };
export const findNodeHandle = () => null;
export const I18nManager = {
  isRTL: false,
  doLeftAndRightSwapInRTL: false,
  allowRTL() {},
  forceRTL() {},
  swapLeftAndRightInRTL() {},
  getConstants: () => ({ isRTL: false, doLeftAndRightSwapInRTL: false }),
};
export const AccessibilityInfo = {
  isReduceMotionEnabled: () => Promise.resolve(false),
  isScreenReaderEnabled: () => Promise.resolve(false),
  isBoldTextEnabled: () => Promise.resolve(false),
  isGrayscaleEnabled: () => Promise.resolve(false),
  isInvertColorsEnabled: () => Promise.resolve(false),
  isReduceTransparencyEnabled: () => Promise.resolve(false),
  addEventListener: () => ({ remove() {} }),
  announceForAccessibility() {},
  setAccessibilityFocus() {},
};
export const BackHandler = {
  addEventListener: () => ({ remove() {} }),
  exitApp() { if (wxAvailable()) wx.navigateBack?.(); },
  removeEventListener() {},
};
export const InteractionManager = {
  runAfterInteractions(task) {
    const promise = new Promise((resolve) => setTimeout(() => resolve(typeof task === 'function' ? task() : task), 0));
    const handle = { then: promise.then.bind(promise), done: promise.then.bind(promise), cancel() {} };
    return handle;
  },
  createInteractionHandle: () => 1,
  clearInteractionHandle() {},
};
const animationType = (type, property) => ({ duration: 300, type, property });
export const LayoutAnimation = {
  configureNext() {},
  create: (duration, type, property) => ({ duration, type, property }),
  Presets: {
    easeInEaseOut: animationType('easeInEaseOut', 'opacity'),
    linear: animationType('linear', 'opacity'),
    spring: animationType('spring', 'opacity'),
  },
  Types: { spring: 'spring', linear: 'linear', easeInEaseOut: 'easeInEaseOut' },
  Properties: { opacity: 'opacity', scaleX: 'scaleX', scaleY: 'scaleY', scaleXY: 'scaleXY' },
  easeInEaseOut() {},
  linear() {},
  spring() {},
};
export const PermissionsAndroid = {
  PERMISSIONS: {},
  RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  request: () => Promise.resolve('granted'),
  check: () => Promise.resolve(true),
  requestMultiple: () => Promise.resolve({}),
};
export const ActionSheetIOS = {
  showActionSheetWithOptions(options = {}, callback = () => {}) {
    if (!wxAvailable() || typeof wx.showActionSheet !== 'function') return;
    wx.showActionSheet({
      itemList: options.options ?? [],
      success: (result) => callback(result.tapIndex),
    });
  },
};

export class NativeEventEmitter {
  constructor() {
    this.listeners = new Map();
  }
  addListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
    return { remove: () => this.listeners.get(type)?.delete(listener) };
  }
  emit(type, ...args) {
    for (const listener of [...this.listeners.get(type) ?? []]) listener(...args);
  }
  removeAllListeners(type) {
    this.listeners.delete(type);
  }
}
export const DeviceEventEmitter = new NativeEventEmitter();
export const TurboModuleRegistry = {
  get: () => null,
  getEnforcing(name) { throw new Error(`TurboModule ${name} is not available on WeChat`); },
};
export const requireNativeComponent = createNativeComponent;
export const codegenNativeComponent = createNativeComponent;
export const DevSettings = { addMenuItem() {}, reload() {} };
export const Settings = { get: () => null, set() {}, watchKeys: () => 0, clearWatch() {} };
export function unstable_batchedUpdates(callback, argument) {
  return callback(argument);
}

function attachImageStatics() {
  Image.resolveAssetSource = (source) => {
    const first = Array.isArray(source) ? source[0] : source;
    if (typeof first === 'string') return { uri: first, width: undefined, height: undefined, scale: 1 };
    if (typeof first === 'number') return { uri: '', width: undefined, height: undefined, scale: 1 };
    return { uri: first?.uri ?? '', width: first?.width, height: first?.height, scale: first?.scale ?? 1 };
  };
  const imageInfo = (uri) => new Promise((resolve, reject) => {
    if (!wxAvailable() || typeof wx.getImageInfo !== 'function') {
      reject(new Error('unavailable'));
      return;
    }
    wx.getImageInfo({ src: uri, success: resolve, fail: reject });
  });
  Image.getSize = (uri, success, failure) => {
    const promise = imageInfo(uri).then(({ width, height }) => ({ width, height }));
    if (typeof success !== 'function') return promise;
    promise.then(({ width, height }) => success(width, height)).catch((error) => failure?.(error));
  };
  // wx.getImageInfo does not accept request headers.
  Image.getSizeWithHeaders = (uri, _headers, success, failure) => Image.getSize(uri, success, failure);
  Image.prefetch = (uri) => imageInfo(uri).then(() => true, () => false);
  Image.queryCache = () => Promise.resolve({});
  Image.abortPrefetch = () => {};
}
attachImageStatics();
