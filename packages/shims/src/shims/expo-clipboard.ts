export const StringFormat = { PLAIN_TEXT: 'plainText', HTML: 'html' } as const;
export const ContentType = { PLAIN_TEXT: 'plain-text', HTML: 'html', IMAGE: 'image', URL: 'url' } as const;
export const isPasteButtonAvailable = false;

type GetStringOptions = { preferredFormat?: (typeof StringFormat)[keyof typeof StringFormat] };
type SetStringOptions = {
  inputFormat?: (typeof StringFormat)[keyof typeof StringFormat];
  android?: { isSensitive?: boolean };
};

function unavailable(method: string, capability: string) {
  const error = new Error(`[react-native-weapp] expo-clipboard.${method} is unavailable: ${capability}`);
  (error as any).code = 'ERR_CLIPBOARD_UNAVAILABLE';
  return error;
}

function nativeClipboard(method: 'getClipboardData' | 'setClipboardData') {
  if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__)
    throw unavailable(method, 'Web preview does not access the clipboard');
  const api = typeof wx === 'undefined' ? undefined : wx;
  if (typeof api?.[method] !== 'function') throw unavailable(method, `wx.${method} is not supported`);
  return api;
}

export async function getStringAsync(options: GetStringOptions = {}): Promise<string> {
  if (options.preferredFormat !== undefined && options.preferredFormat !== StringFormat.PLAIN_TEXT)
    throw unavailable('getStringAsync', 'only plain text is supported');
  const api = nativeClipboard('getClipboardData');
  return new Promise((resolve, reject) =>
    api.getClipboardData({
      success(result: { data?: string }) {
        if (typeof result?.data !== 'string')
          reject(new Error('[react-native-weapp] wx.getClipboardData returned no text'));
        else resolve(result.data);
      },
      fail: reject,
    }),
  );
}

export async function setStringAsync(text: string, options: SetStringOptions = {}): Promise<boolean> {
  if (typeof text !== 'string')
    throw new TypeError('[react-native-weapp] expo-clipboard.setStringAsync requires a string');
  if (options.inputFormat !== undefined && options.inputFormat !== StringFormat.PLAIN_TEXT)
    throw unavailable('setStringAsync', 'only plain text is supported');
  if (options.android?.isSensitive)
    throw unavailable('setStringAsync', 'sensitive clipboard protection is not supported');
  const api = nativeClipboard('setClipboardData');
  return new Promise((resolve, reject) =>
    api.setClipboardData({ data: text, success: () => resolve(true), fail: reject }),
  );
}

export async function hasStringAsync(): Promise<boolean> {
  return (await getStringAsync()).length > 0;
}

export function setString(text: string): never {
  throw unavailable('setString', 'synchronous clipboard writes are not supported; use setStringAsync');
}
export async function getImageAsync(options: { format: 'png' | 'jpeg'; jpegQuality?: number }): Promise<never> {
  throw unavailable('getImageAsync', 'image clipboard content is not supported');
}
export async function setImageAsync(
  base64Image: string,
  options?: { android?: { isSensitive?: boolean } },
): Promise<never> {
  throw unavailable('setImageAsync', 'image clipboard content is not supported');
}
export async function hasImageAsync(): Promise<never> {
  throw unavailable('hasImageAsync', 'image clipboard content is not supported');
}
export async function getUrlAsync(): Promise<never> {
  throw unavailable('getUrlAsync', 'typed URL clipboard content is not supported');
}
export async function setUrlAsync(url: string): Promise<never> {
  throw unavailable('setUrlAsync', 'typed URL clipboard content is not supported; use setStringAsync for plain text');
}
export async function hasUrlAsync(): Promise<never> {
  throw unavailable('hasUrlAsync', 'typed URL clipboard content is not supported');
}
export function addClipboardListener(listener: (event: { contentTypes: string[] }) => void): never {
  throw unavailable('addClipboardListener', 'clipboard change subscriptions are not supported');
}
export function removeClipboardListener(subscription: { remove(): void }): void {
  subscription.remove();
}
export function ClipboardPasteButton(): null {
  return null;
}

export default {
  StringFormat,
  ContentType,
  isPasteButtonAvailable,
  ClipboardPasteButton,
  getStringAsync,
  setStringAsync,
  hasStringAsync,
  setString,
  getImageAsync,
  setImageAsync,
  hasImageAsync,
  getUrlAsync,
  setUrlAsync,
  hasUrlAsync,
  addClipboardListener,
  removeClipboardListener,
};
