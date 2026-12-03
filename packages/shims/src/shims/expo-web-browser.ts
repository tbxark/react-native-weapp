export enum WebBrowserResultType {
  CANCEL = 'cancel',
  DISMISS = 'dismiss',
  OPENED = 'opened',
  LOCKED = 'locked',
}

export enum WebBrowserPresentationStyle {
  FULL_SCREEN = 'fullScreen',
  PAGE_SHEET = 'pageSheet',
  FORM_SHEET = 'formSheet',
  CURRENT_CONTEXT = 'currentContext',
  OVER_FULL_SCREEN = 'overFullScreen',
  OVER_CURRENT_CONTEXT = 'overCurrentContext',
  POPOVER = 'popover',
  AUTOMATIC = 'automatic',
}

function unavailableError(method: string) {
  return Object.assign(
    new Error(
      `[react-native-weapp] expo-web-browser.${method} is unavailable: system browser lifecycle and authentication sessions are not supported in WeChat Mini Programs`,
    ),
    { code: 'ERR_WEB_BROWSER_UNAVAILABLE' },
  );
}

function unsupportedAsync(method: string) {
  return async (..._args: unknown[]): Promise<never> => {
    throw unavailableError(method);
  };
}

function unsupportedSync(method: string) {
  return (..._args: unknown[]): never => {
    throw unavailableError(method);
  };
}

export const getCustomTabsSupportingBrowsersAsync = unsupportedAsync('getCustomTabsSupportingBrowsersAsync');
export const warmUpAsync = unsupportedAsync('warmUpAsync');
export const mayInitWithUrlAsync = unsupportedAsync('mayInitWithUrlAsync');
export const coolDownAsync = unsupportedAsync('coolDownAsync');
export const openBrowserAsync = unsupportedAsync('openBrowserAsync');
export const openAuthSessionAsync = unsupportedAsync('openAuthSessionAsync');
export const dismissBrowser = unsupportedAsync('dismissBrowser');
export const dismissAuthSession = unsupportedSync('dismissAuthSession');
export const maybeCompleteAuthSession = unsupportedSync('maybeCompleteAuthSession');
