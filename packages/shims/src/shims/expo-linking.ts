import { useSyncExternalStore } from 'react';
import { getLatestEntryPath, Linking } from '@react-native-weapp/components/apis/linking';

export function createURL(path: any = '', { queryParams, scheme = 'weapp' }: any = {}) {
  const clean = String(path).replace(/^\/+/, '');
  const query = Object.entries(queryParams ?? {})
    .filter(([, value]: any) => value != null)
    .map(([key, value]: any) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  if (!query) return `${scheme}:///${clean}`;
  const fragmentIndex = clean.indexOf('#');
  const head = fragmentIndex < 0 ? clean : clean.slice(0, fragmentIndex);
  const fragment = fragmentIndex < 0 ? '' : clean.slice(fragmentIndex);
  let separator = '?';
  if (head.includes('?')) separator = /[?&]$/.test(head) ? '' : '&';
  return `${scheme}:///${head}${separator}${query}${fragment}`;
}

function decodeQueryPart(part: any) {
  const value = part.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parse(url: any = '') {
  const match = /^([\w+-]+):\/\/?([^/?#]*)([^?#]*)(?:\?([^#]*))?/.exec(String(url));
  const query: any[] = [];
  for (const pair of (match?.[4] ?? '').split('&')) {
    const separator = pair.indexOf('=');
    const key = separator < 0 ? pair : pair.slice(0, separator);
    const value = separator < 0 ? '' : pair.slice(separator + 1);
    if (key) query.push([decodeQueryPart(key), decodeQueryPart(value)]);
  }
  return {
    scheme: match?.[1] ?? null,
    hostname: match?.[2] || null,
    path: (match?.[3] ?? '').replace(/^\/+/, '') || null,
    queryParams: Object.fromEntries(query),
  };
}
function asURL(path: any) {
  return path ? `weapp://${path}` : null;
}

function subscribe(notify: any) {
  const subscription = addEventListener('url', notify);
  return () => subscription.remove();
}

export function useLinkingURL() {
  return useSyncExternalStore(subscribe, getLinkingURL);
}
export const useURL = useLinkingURL;

export async function getInitialURL() {
  return asURL(await Linking.getInitialURL());
}
export async function parseInitialURLAsync() {
  const url = await getInitialURL();
  return url ? parse(url) : { path: null, hostname: null, scheme: null, queryParams: null };
}
export function addEventListener(type: any, listener: any) {
  return Linking.addEventListener(type, ({ url }: any) => listener({ url: asURL(url) }));
}
export function openURL(url: any) {
  return Linking.openURL(url);
}
export const canOpenURL = Linking.canOpenURL;
export function openSettings() {
  return Linking.openSettings();
}
export function getLinkingURL() {
  return asURL(getLatestEntryPath());
}
export default {
  createURL,
  parse,
  useURL,
  useLinkingURL,
  getInitialURL,
  parseInitialURLAsync,
  getLinkingURL,
  addEventListener,
  openURL,
  canOpenURL,
  openSettings,
};
