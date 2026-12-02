const prefix = 'rnw-async:';
const memory = new Map();

function backend() {
  return typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function' ? wx : null;
}
function storageKey(key) {
  return `${prefix}${String(key)}`;
}
function readRaw(key) {
  const target = backend();
  const name = storageKey(key);
  if (!target) {
    const value = memory.get(name);
    return value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'v') ? value.v : null;
  }
  const value = target.getStorageSync?.(name);
  if (value == null || value === '') return null;
  if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'v')) return value.v;
  return null;
}
function writeRaw(key, value) {
  const target = backend();
  const name = storageKey(key);
  if (!target) memory.set(name, { v: value });
  else target.setStorageSync?.(name, { v: value });
}
function removeRaw(key) {
  const target = backend();
  const name = storageKey(key);
  if (!target) memory.delete(name);
  else target.removeStorageSync?.(name);
}
function allKeys() {
  const target = backend();
  if (!target) return [...memory.keys()].filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
  return (target.getStorageInfoSync?.().keys ?? [])
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));
}
function mergeValues(oldValue, newValue) {
  try {
    const merged = { ...JSON.parse(oldValue ?? '{}'), ...JSON.parse(newValue) };
    return JSON.stringify(merged);
  } catch {
    return newValue;
  }
}
function callbackify(promise, callback) {
  if (typeof callback === 'function') {
    promise.then((value) => callback(null, value), (error) => callback(error));
  }
  return promise;
}

export function getItem(key, callback) {
  return callbackify(Promise.resolve(readRaw(key)), callback);
}
export function setItem(key, value, callback) {
  writeRaw(key, value);
  return callbackify(Promise.resolve(), callback);
}
export function removeItem(key, callback) {
  removeRaw(key);
  return callbackify(Promise.resolve(), callback);
}
export function mergeItem(key, value, callback) {
  writeRaw(key, mergeValues(readRaw(key), value));
  return callbackify(Promise.resolve(), callback);
}
export function clear(callback) {
  const target = backend();
  if (!target) memory.clear();
  else {
    for (const key of target.getStorageInfoSync?.().keys ?? []) {
      if (key.startsWith(prefix)) target.removeStorageSync?.(key);
    }
  }
  return callbackify(Promise.resolve(), callback);
}
export function getAllKeys(callback) {
  return callbackify(Promise.resolve(allKeys()), callback);
}
export function multiGet(keys, callback) {
  return callbackify(Promise.resolve(keys.map((key) => [key, readRaw(key)])), callback);
}
export function multiSet(pairs, callback) {
  for (const [key, value] of pairs) writeRaw(key, value);
  return callbackify(Promise.resolve(), callback);
}
export function multiRemove(keys, callback) {
  for (const key of keys) removeRaw(key);
  return callbackify(Promise.resolve(), callback);
}
export function multiMerge(pairs, callback) {
  for (const [key, value] of pairs) writeRaw(key, mergeValues(readRaw(key), value));
  return callbackify(Promise.resolve(), callback);
}
export function flushGetRequests() {}
export function useAsyncStorage(key) {
  return {
    getItem: () => getItem(key),
    setItem: (value) => setItem(key, value),
    mergeItem: (value) => mergeItem(key, value),
    removeItem: () => removeItem(key),
  };
}
const AsyncStorage = { getItem, setItem, removeItem, mergeItem, clear, getAllKeys, multiGet, multiSet, multiRemove, multiMerge, flushGetRequests, useAsyncStorage };
export default AsyncStorage;