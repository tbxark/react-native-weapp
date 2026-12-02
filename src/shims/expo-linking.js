import { Linking } from '../rn-extra.js';

export function createURL(path = '', { queryParams, scheme = 'weapp' } = {}) {
  const clean = String(path).replace(/^\/+/, '');
  const query = queryParams ? `?${Object.entries(queryParams).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&')}` : '';
  return `${scheme}:///${clean}${query}`;
}
export function parse(url = '') {
  const match = /^([\w+-]+):\/\/?([^/?#]*)([^?#]*)(?:\?([^#]*))?/.exec(String(url));
  const queryParams = {};
  if (match?.[4]) {
    for (const pair of match[4].split('&')) {
      const [key, value = ''] = pair.split('=');
      if (key) queryParams[decodeURIComponent(key)] = decodeURIComponent(value);
    }
  }
  return {
    scheme: match?.[1] ?? null,
    hostname: match?.[2] || null,
    path: (match?.[3] ?? '').replace(/^\/+/, '') || null,
    queryParams,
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
