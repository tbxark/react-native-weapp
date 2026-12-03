import { useEffect, useState } from 'react';

const wxApi = () => (typeof wx === 'undefined' ? undefined : wx);

export const Platform = {
  OS: 'weapp',
  select(options: any) {
    if (Object.prototype.hasOwnProperty.call(options, 'weapp')) return options.weapp;
    if (Object.prototype.hasOwnProperty.call(options, 'native')) return options.native;
    return options.default;
  },
  Version: typeof wx === 'undefined' ? '0' : (wx.getAppBaseInfo?.().SDKVersion ?? '0'),
  isPad: false,
  isTV: false,
  isTesting: false,
  isDisableAnimations: false,
  constants: { reactNativeVersion: { major: 0, minor: 88, patch: 0 }, systemName: 'weapp' },
};

function windowInfo() {
  const api = wxApi();
  if (api?.getWindowInfo) return api.getWindowInfo();
  const browser = globalThis.window ?? globalThis;
  const width = browser.innerWidth ?? 375;
  const height = browser.innerHeight ?? 667;
  return {
    windowWidth: width,
    windowHeight: height,
    screenWidth: browser.screen?.width || width,
    screenHeight: browser.screen?.height || height,
    pixelRatio: browser.devicePixelRatio ?? 2,
  };
}

function dimensions(info: any, kind: any) {
  return {
    width: kind === 'screen' ? info.screenWidth : info.windowWidth,
    height: kind === 'screen' ? info.screenHeight : info.windowHeight,
    scale: info.pixelRatio ?? 2,
    fontScale: 1,
  };
}

export const Dimensions = {
  get(kind: any) {
    return dimensions(windowInfo(), kind);
  },
  addEventListener(type: any, callback: any) {
    if (type !== 'change') return { remove() {} };
    const api = wxApi();
    const handler = () => {
      const info = windowInfo();
      callback({ window: dimensions(info, 'window'), screen: dimensions(info, 'screen') });
    };
    if (api?.onWindowResize) {
      api.onWindowResize(handler);
      return { remove: () => api.offWindowResize?.(handler) };
    }
    const browser = globalThis.window;
    browser?.addEventListener?.('resize', handler);
    return { remove: () => browser?.removeEventListener?.('resize', handler) };
  },
};

export function useWindowDimensions() {
  const [dimensions, setDimensions] = useState(() => Dimensions.get('window'));
  useEffect(() => {
    const update = (next: any) =>
      setDimensions((current: any) =>
        current.width === next.width && current.height === next.height && current.scale === next.scale ? current : next,
      );
    const subscription = Dimensions.addEventListener('change', ({ window }: any) => update(window));
    update(Dimensions.get('window'));
    return () => subscription.remove();
  }, []);
  return dimensions;
}

export const PixelRatio = {
  get: () => Dimensions.get('window').scale,
  getFontScale: () => 1,
  getPixelSizeForLayoutSize: (value: any) => Math.round(value * PixelRatio.get()),
  roundToNearestPixel: (value: any) => Math.round(value * PixelRatio.get()) / PixelRatio.get(),
};

function pressButton(button: any) {
  button?.onPress?.();
}

export const Alert = {
  alert(title: any, message?: any, buttons: any = [], options?: any) {
    const items = buttons.length ? buttons : [{}];
    const api = wxApi();
    if (items.length <= 2) {
      const cancel =
        items.length === 2 ? (items.find((button: any) => button.style === 'cancel') ?? items[0]) : undefined;
      const confirm = items.length === 2 ? items.find((button: any) => button !== cancel) : items[0];
      if (api?.showModal) {
        api.showModal({
          title,
          content: message,
          showCancel: items.length === 2,
          cancelText: cancel?.text ?? 'Cancel',
          confirmText: confirm?.text ?? 'OK',
          success: (result: any) => pressButton(result.confirm ? confirm : result.cancel ? cancel : undefined),
        });
      } else if (items.length === 2 && globalThis.window?.confirm) {
        pressButton(globalThis.window.confirm([title, message].filter(Boolean).join('\n')) ? confirm : cancel);
      } else {
        globalThis.window?.alert?.([title, message].filter(Boolean).join('\n'));
        if (items.length === 1) pressButton(confirm);
      }
      return;
    }
    const choices = items.slice(0, 6);
    if (api?.showActionSheet) {
      api.showActionSheet({
        alertText: [title, message].filter(Boolean).join('\n'),
        itemList: choices.map((button: any) => button.text ?? ''),
        success: (result: any) => pressButton(choices[result.tapIndex]),
        fail: () => options?.onDismiss?.(),
      });
    } else {
      globalThis.window?.alert?.([title, message].filter(Boolean).join('\n'));
    }
  },
};

export const Keyboard = {
  dismiss() {
    wxApi()?.hideKeyboard?.();
  },
  addListener(type: any, callback: any) {
    const api = wxApi();
    if (!api?.onKeyboardHeightChange) return { remove() {} };
    const handler = (event: any = {}) => {
      const height = Number(event.height ?? 0);
      if ((height > 0 && type.endsWith('Show')) || (height === 0 && type.endsWith('Hide'))) {
        callback(height > 0 ? { endCoordinates: { height } } : undefined);
      }
    };
    api.onKeyboardHeightChange(handler);
    return { remove: () => api.offKeyboardHeightChange?.(handler) };
  },
  removeAllListeners() {},
};

function webColorScheme() {
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const Appearance = {
  getColorScheme() {
    return wxApi()?.getAppBaseInfo?.().theme ?? webColorScheme();
  },
  addChangeListener(callback: any) {
    const api = wxApi();
    if (api?.onThemeChange) {
      const handler = ({ theme }: any = {}) => callback({ colorScheme: theme ?? 'light' });
      api.onThemeChange(handler);
      return { remove: () => api.offThemeChange?.(handler) };
    }
    const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media?.addEventListener) return { remove() {} };
    const handler = () => callback({ colorScheme: webColorScheme() });
    media.addEventListener('change', handler);
    return { remove: () => media.removeEventListener?.('change', handler) };
  },
};

export function useColorScheme() {
  const [scheme, setScheme] = useState(() => Appearance.getColorScheme());
  useEffect(() => {
    const subscription = Appearance.addChangeListener(({ colorScheme }: any) => setScheme(colorScheme));
    return () => subscription.remove();
  }, []);
  return scheme;
}

export const Vibration = {
  vibrate(pattern?: any) {
    const api = wxApi();
    if (!api) return;
    if (Array.isArray(pattern) || pattern == null || pattern <= 100) api.vibrateShort?.({ type: 'medium' });
    else api.vibrateLong?.();
  },
  cancel() {},
};

export const ToastAndroid = {
  SHORT: 0,
  LONG: 1,
  show(message: any, duration?: any) {
    wxApi()?.showToast?.({ title: message, icon: 'none', duration: duration === ToastAndroid.LONG ? 3500 : 2000 });
  },
  showWithGravity(message: any, duration?: any) {
    ToastAndroid.show(message, duration);
  },
  showWithGravityAndOffset(message: any, duration?: any) {
    ToastAndroid.show(message, duration);
  },
};

let lastAppState = 'active';
const miniProgram = () => (typeof getApp === 'function' ? getApp() : undefined);
const documentAppState = (document: any) => (document.hidden ? 'background' : 'active');

export const AppState = {
  get currentState() {
    const document = !wxApi() && globalThis.document;
    return document ? documentAppState(document) : (miniProgram()?.rnWeappAppState ?? lastAppState);
  },
  set currentState(state: any) {
    lastAppState = state;
    const app = miniProgram();
    if (app?.rnWeappAppState) app.rnWeappAppState = state;
  },
  addEventListener(type: any, callback: any) {
    if (type !== 'change') return { remove() {} };
    const api = wxApi();
    if (api) {
      let active = true;
      const notify = (state: any) => {
        if (!active) return;
        AppState.currentState = state;
        callback(state);
      };
      const show = () => notify('active');
      const hide = () => notify('background');
      api.onAppShow?.(show);
      api.onAppHide?.(hide);
      return {
        remove() {
          if (!active) return;
          active = false;
          api.offAppShow?.(show);
          api.offAppHide?.(hide);
        },
      };
    }
    const document = globalThis.document;
    if (!document) return { remove() {} };
    let previous = documentAppState(document);
    const update = () => {
      const state = documentAppState(document);
      if (state === previous) return;
      previous = state;
      callback(state);
    };
    document.addEventListener('visibilitychange', update);
    return { remove: () => document.removeEventListener('visibilitychange', update) };
  },
};
