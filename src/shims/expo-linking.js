import { Linking } from '../rn-extra.js';

export function createURL(path = '', { queryParams, scheme = 'weapp' } = {}) {
  const clean = String(path).replace(/^\/+/, '');
  const query = Object.entries(queryParams ?? {})
    .filter(([, value]) => value != null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  if (!query) return `${scheme}:///${clean}`;
  const fragmentIndex = clean.indexOf('#');
  const head = fragmentIndex < 0 ? clean : clean.slice(0, fragmentIndex);
  const fragment = fragmentIndex < 0 ? '' : clean.slice(fragmentIndex);
  let separator = '?';
  if (head.includes('?')) separator = /[?&]$/.test(head) ? '' : '&';
  return `${scheme}:///${head}${separator}${query}${fragment}`;
}

function decodeQueryPart(part) {
  const value = part.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parse(url = '') {
  const match = /^([\w+-]+):\/\/?([^/?#]*)([^?#]*)(?:\?([^#]*))?/.exec(String(url));
  const query = [];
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
export function useURL() {
  return null;
}
export function useLinkingURL() {
  return null;
}
export function getInitialURL() {
  return Promise.resolve(null);
}
export function addEventListener() {
  return { remove() {} };
}
export function openURL(url) {
  return Linking.openURL(url);
}
export function canOpenURL() {
  return Promise.resolve(false);
}
export function openSettings() {
  return Linking.openSettings();
}
export function getLinkingURL() {
  return null;
}
export default { createURL, parse, useURL, useLinkingURL, getInitialURL, addEventListener, openURL, canOpenURL, openSettings };
