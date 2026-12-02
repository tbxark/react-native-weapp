import { useEffect, useState } from 'react';

const loaded = new Map();
const loading = new Map();

async function registerFont(family, source) {
  const uri = typeof source === 'string' ? source : source?.uri;
  if (!family || typeof uri !== 'string' || !uri.trim()) {
    throw new Error(`expo-font requires a family and a font URL: ${family}`);
  }
  const url = `url(${JSON.stringify(uri)})`;
  if (typeof wx !== 'undefined' && typeof wx.loadFontFace === 'function') {
    await new Promise((resolve, reject) => wx.loadFontFace({
      family, source: url, global: true, scopes: ['webview', 'native'],
      success: resolve,
      fail: reject,
    }));
    return;
  }
  const fonts = globalThis.document?.fonts;
  if (typeof globalThis.FontFace !== 'function' || !fonts) throw new Error('font loading is unavailable in this environment');
  const face = await new globalThis.FontFace(family, url).load();
  fonts.add(face);
  return () => fonts.delete(face);
}

function loadFont(family, source) {
  if (loaded.has(family)) return Promise.resolve();
  if (loading.has(family)) return loading.get(family);
  const request = Promise.resolve().then(() => registerFont(family, source)).then((unregister) => {
    loading.delete(family);
    loaded.set(family, unregister);
  }, (error) => {
    loading.delete(family);
    throw new Error(`expo-font could not load ${family}: ${error?.errMsg ?? error?.message ?? error}`);
  });
  loading.set(family, request);
  return request;
}

export async function loadAsync(fonts, source) {
  if (typeof fonts === 'string') return loadFont(fonts, source);
  if (!fonts || typeof fonts !== 'object' || Array.isArray(fonts)) throw new Error('expo-font requires a font map or family name');
  await Promise.all(Object.entries(fonts).map(([family, asset]) => loadFont(family, asset)));
}

export function useFonts(map) {
  const [state, setState] = useState([false, null]);
  useEffect(() => {
    let active = true;
    loadAsync(map).then(
      () => { if (active) setState([true, null]); },
      (error) => { if (active) setState([false, error]); },
    );
    return () => { active = false; };
  }, []);
  return state;
}
export function isLoaded(family) {
  return loaded.has(family);
}
export function isLoading(family) {
  return loading.has(family);
}
export async function unloadAllAsync() {
  await Promise.all([...loaded.keys()].map((family) => unloadAsync(family)));
}
export async function unloadAsync(family) {
  loaded.get(family)?.();
  loaded.delete(family);
}
export function getLoadedFonts() {
  return [...loaded.keys()];
}
export function processFontFamily() {
  return null;
}
export default { loadAsync, useFonts, isLoaded, isLoading, unloadAllAsync, unloadAsync, getLoadedFonts, processFontFamily };
