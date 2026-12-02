import { useEffect, useState } from 'react';
const loaded = new Set();
const loading = new Set();

function urlOf(source) {
  if (typeof source === 'string') return source;
  if (typeof source === 'number') return '';
  return source?.uri ?? '';
}

export function loadAsync(map) {
  const entries = typeof map === 'object' && map !== null ? Object.entries(map) : [];
  return Promise.all(entries.map(([family, source]) => {
    loading.add(family);
    return new Promise((resolve) => {
      if (typeof wx === 'undefined' || typeof wx.loadFontFace !== 'function') {
        loading.delete(family);
        loaded.add(family);
        resolve(undefined);
        return;
      }
      wx.loadFontFace({
        family,
        source: `url("${urlOf(source)}")`,
        global: true,
        scopes: ['webview', 'native'],
        success: () => { loading.delete(family); loaded.add(family); resolve(undefined); },
        fail: () => { loading.delete(family); loaded.add(family); resolve(undefined); },
      });
    });
  })).then(() => undefined);
}

export function useFonts(map) {
  const [loadedState, setLoaded] = useState(false);
  const [error] = useState(null);
  useEffect(() => {
    let active = true;
    loadAsync(map).then(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);
  return [loadedState, error];
}
export function isLoaded(family) {
  return loaded.has(family);
}
export function isLoading(family) {
  return loading.has(family);
}
export function unloadAllAsync() {
  loaded.clear();
  return Promise.resolve();
}
export function unloadAsync(family) {
  loaded.delete(family);
  return Promise.resolve();
}
export function getLoadedFonts() {
  return [...loaded];
}
export function processFontFamily() {
  return null;
}
export default { loadAsync, useFonts, isLoaded, isLoading, unloadAllAsync, unloadAsync, getLoadedFonts, processFontFamily };
