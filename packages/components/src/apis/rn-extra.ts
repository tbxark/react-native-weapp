import { createNativeComponent } from '../native-component.js';
import { Image } from '../components/primitives.js';

const wxAvailable = () => typeof wx !== 'undefined';

function clipboardText(text: any, toast: any = 'Link copied') {
  if (!wxAvailable() || typeof wx.setClipboardData !== 'function') return false;
  wx.setClipboardData({ data: text });
  wx.showToast?.({ title: toast, icon: 'none' });
  return true;
}

export const Share = {
  sharedAction: 'sharedAction',
  dismissedAction: 'dismissedAction',
  share({ message = '', url, title }: any = {}) {
    const text = `${title ? `${title}\n` : ''}${message}${url ? ` ${url}` : ''}`;
    clipboardText(text, 'Content copied');
    return Promise.resolve({ action: Share.sharedAction });
  },
};

export function processColor(color: any) {
  if (color == null) return color;
  const value = String(color).trim().toLowerCase();
  const named: Record<string, number[]> = {
    black: [0, 0, 0],
    white: [255, 255, 255],
    red: [255, 0, 0],
    green: [0, 128, 0],
    blue: [0, 0, 255],
    gray: [128, 128, 128],
    transparent: [0, 0, 0, 0],
  };
  let rgba = named[value] ? [...named[value]] : undefined;
  if (rgba?.length === 3) rgba[3] = 1;
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(value);
  if (hex) {
    let raw = hex[1];
    if (raw.length === 3 || raw.length === 4) raw = [...raw].map((char: any) => char + char).join('');
    rgba = [0, 2, 4].map((index: any) => parseInt(raw.slice(index, index + 2), 16));
    rgba[3] = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1;
  }
  const rgb = /^rgba?\(\s*([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1].split(',').map((part: any) => Number(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite))
      rgba = [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  if (!rgba) return undefined;
  const [red, green, blue] = rgba.map((part: any) => Math.max(0, Math.min(255, Math.round(part))));
  const alpha = Math.max(0, Math.min(255, Math.round((rgba[3] ?? 1) * 255)));
  return ((alpha << 24) | (red << 16) | (green << 8) | blue) >>> 0;
}

export function PlatformColor(...names: any[]) {
  return { semantic: names };
}

const registry = new Map();
export const AppRegistry = {
  registerComponent(name: any, getter: any) {
    registry.set(name, getter);
    return name;
  },
  getAppKeys: () => [...registry.keys()],
  runApplication() {},
  unmountApplicationComponentAtRootTag() {},
};

export const NativeModules: Record<string, any> = {};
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
  exitApp() {
    if (wxAvailable()) wx.navigateBack?.();
  },
  removeEventListener() {},
};
export const InteractionManager = {
  runAfterInteractions(task: any) {
    const promise = new Promise((resolve: any) =>
      setTimeout(() => resolve(typeof task === 'function' ? task() : task), 0),
    );
    const handle = { then: promise.then.bind(promise), done: promise.then.bind(promise), cancel() {} };
    return handle;
  },
  createInteractionHandle: () => 1,
  clearInteractionHandle() {},
};
const animationType = (type: any, property: any) => ({ duration: 300, type, property });
export const LayoutAnimation = {
  configureNext() {},
  create: (duration: any, type: any, property: any) => ({ duration, type, property }),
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
  showActionSheetWithOptions(options: any = {}, callback: any = () => {}) {
    if (!wxAvailable() || typeof wx.showActionSheet !== 'function') return;
    wx.showActionSheet({
      itemList: options.options ?? [],
      success: (result: any) => callback(result.tapIndex),
    });
  },
};

export class NativeEventEmitter {
  declare listeners: any;
  constructor() {
    this.listeners = new Map();
  }
  addListener(type: any, listener: any) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
    return { remove: () => this.listeners.get(type)?.delete(listener) };
  }
  emit(type: any, ...args: any[]) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(...args);
  }
  removeAllListeners(type: any) {
    this.listeners.delete(type);
  }
}
export const DeviceEventEmitter = new NativeEventEmitter();
export const TurboModuleRegistry = {
  get: () => null,
  getEnforcing(name: any) {
    throw new Error(`TurboModule ${name} is not available on WeChat`);
  },
};
export const requireNativeComponent = createNativeComponent;
export const codegenNativeComponent = createNativeComponent;
export const DevSettings = { addMenuItem() {}, reload() {} };
export const Settings = { get: () => null, set() {}, watchKeys: () => 0, clearWatch() {} };
export function unstable_batchedUpdates(callback: any, argument: any) {
  return callback(argument);
}

function attachImageStatics() {
  (Image as any).resolveAssetSource = (source: any) => {
    const first = Array.isArray(source) ? source[0] : source;
    if (typeof first === 'string') return { uri: first, width: undefined, height: undefined, scale: 1 };
    if (typeof first === 'number') return { uri: '', width: undefined, height: undefined, scale: 1 };
    return { uri: first?.uri ?? '', width: first?.width, height: first?.height, scale: first?.scale ?? 1 };
  };
  const imageInfo = (uri: any) =>
    new Promise((resolve: any, reject: any) => {
      if (!wxAvailable() || typeof wx.getImageInfo !== 'function') {
        reject(new Error('unavailable'));
        return;
      }
      wx.getImageInfo({ src: uri, success: resolve, fail: reject });
    });
  (Image as any).getSize = (uri: any, success: any, failure: any) => {
    const promise = imageInfo(uri).then(({ width, height }: any) => ({ width, height }));
    if (typeof success !== 'function') return promise;
    promise.then(({ width, height }: any) => success(width, height)).catch((error: any) => failure?.(error));
  };
  // wx.getImageInfo does not accept request headers.
  (Image as any).getSizeWithHeaders = (uri: any, _headers: any, success: any, failure: any) =>
    (Image as any).getSize(uri, success, failure);
  (Image as any).prefetch = (uri: any) =>
    imageInfo(uri).then(
      () => true,
      () => false,
    );
  (Image as any).queryCache = () => Promise.resolve({});
  (Image as any).abortPrefetch = () => {};
}
attachImageStatics();
