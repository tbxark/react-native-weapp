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
function isMergeableObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function mergeObjects(oldObject, newObject) {
  // A null prototype makes __proto__ and constructor ordinary own keys.
  const result = Object.create(null);
  for (const key of Object.keys(oldObject)) result[key] = oldObject[key];
  for (const key of Object.keys(newObject)) {
    const previous = result[key];
    const next = newObject[key];
    result[key] = isMergeableObject(previous) && isMergeableObject(next)
      ? mergeObjects(previous, next)
      : next;
  }
  return result;
}
function mergeValues(oldValue, newValue) {
  try {
    const previous = JSON.parse(oldValue ?? '{}');
    const next = JSON.parse(newValue);
    return JSON.stringify(isMergeableObject(previous) && isMergeableObject(next)
      ? mergeObjects(previous, next)
      : next);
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

function execute(operation, callback, multi = false, rejectMany = false) {
  const notify = multi && typeof callback === 'function'
    ? (error, value) => callback(error == null ? null : Array.isArray(error) ? error : [error], value)
    : callback;
  try {
    return callbackify(Promise.resolve(operation()), notify);
  } catch (error) {
    return callbackify(Promise.reject(rejectMany ? [error] : error), notify);
  }
}

export function getItem(key, callback) {
  return execute(() => readRaw(key), callback);
}
export function setItem(key, value, callback) {
  return execute(() => { writeRaw(key, value); }, callback);
}
export function removeItem(key, callback) {
  return execute(() => { removeRaw(key); }, callback);
}
export function mergeItem(key, value, callback) {
  return execute(() => { writeRaw(key, mergeValues(readRaw(key), value)); }, callback);
}
export function clear(callback) {
  return execute(() => {
    const target = backend();
    if (!target) memory.clear();
    else {
      for (const key of target.getStorageInfoSync?.().keys ?? []) {
        if (key.startsWith(prefix)) target.removeStorageSync?.(key);
      }
    }
  }, callback);
}
export function getAllKeys(callback) {
  return execute(allKeys, callback);
}
export function multiGet(keys, callback) {
  return execute(() => keys.map((key) => [key, readRaw(key)]), callback, true);
}
export function multiSet(pairs, callback) {
  return execute(() => { for (const [key, value] of pairs) writeRaw(key, value); }, callback, true, true);
}
export function multiRemove(keys, callback) {
  return execute(() => { for (const key of keys) removeRaw(key); }, callback, true, true);
}
export function multiMerge(pairs, callback) {
  return execute(() => { for (const [key, value] of pairs) writeRaw(key, mergeValues(readRaw(key), value)); }, callback, true, true);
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