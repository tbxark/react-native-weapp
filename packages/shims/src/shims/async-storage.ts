const prefix = 'rnw-async:';
const memory = new Map();

function backend() {
  return typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function' ? wx : null;
}
function storageKey(key: any) {
  return `${prefix}${String(key)}`;
}
function readRaw(key: any) {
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
function writeRaw(key: any, value: any) {
  const target = backend();
  const name = storageKey(key);
  if (!target) memory.set(name, { v: value });
  else target.setStorageSync?.(name, { v: value });
}
function removeRaw(key: any) {
  const target = backend();
  const name = storageKey(key);
  if (!target) memory.delete(name);
  else target.removeStorageSync?.(name);
}
function allKeys() {
  const target = backend();
  if (!target)
    return [...memory.keys()].filter((key: any) => key.startsWith(prefix)).map((key: any) => key.slice(prefix.length));
  return (target.getStorageInfoSync?.().keys ?? [])
    .filter((key: any) => key.startsWith(prefix))
    .map((key: any) => key.slice(prefix.length));
}
function isMergeableObject(value: any) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function mergeObjects(oldObject: any, newObject: any) {
  // A null prototype makes __proto__ and constructor ordinary own keys.
  const result = Object.create(null);
  for (const key of Object.keys(oldObject)) result[key] = oldObject[key];
  for (const key of Object.keys(newObject)) {
    const previous = result[key];
    const next = newObject[key];
    result[key] = isMergeableObject(previous) && isMergeableObject(next) ? mergeObjects(previous, next) : next;
  }
  return result;
}
function mergeValues(oldValue: any, newValue: any) {
  try {
    const previous = JSON.parse(oldValue ?? '{}');
    const next = JSON.parse(newValue);
    return JSON.stringify(isMergeableObject(previous) && isMergeableObject(next) ? mergeObjects(previous, next) : next);
  } catch {
    return newValue;
  }
}
function callbackify(promise: any, callback: any) {
  if (typeof callback === 'function') {
    promise.then(
      (value: any) => callback(null, value),
      (error: any) => callback(error),
    );
  }
  return promise;
}

function execute(operation: any, callback: any, multi: any = false, rejectMany: any = false) {
  const notify =
    multi && typeof callback === 'function'
      ? (error: any, value: any) => callback(error == null ? null : Array.isArray(error) ? error : [error], value)
      : callback;
  try {
    return callbackify(Promise.resolve(operation()), notify);
  } catch (error: any) {
    return callbackify(Promise.reject(rejectMany ? [error] : error), notify);
  }
}

export function getItem(key: any, callback?: any) {
  return execute(() => readRaw(key), callback);
}
export function setItem(key: any, value: any, callback?: any) {
  return execute(() => {
    writeRaw(key, value);
  }, callback);
}
export function removeItem(key: any, callback?: any) {
  return execute(() => {
    removeRaw(key);
  }, callback);
}
export function mergeItem(key: any, value: any, callback?: any) {
  return execute(() => {
    writeRaw(key, mergeValues(readRaw(key), value));
  }, callback);
}
export function clear(callback: any) {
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
export function getAllKeys(callback: any) {
  return execute(allKeys, callback);
}
export function multiGet(keys: any, callback: any) {
  return execute(() => keys.map((key: any) => [key, readRaw(key)]), callback, true);
}
export function multiSet(pairs: any, callback: any) {
  return execute(
    () => {
      for (const [key, value] of pairs) writeRaw(key, value);
    },
    callback,
    true,
    true,
  );
}
export function multiRemove(keys: any, callback: any) {
  return execute(
    () => {
      for (const key of keys) removeRaw(key);
    },
    callback,
    true,
    true,
  );
}
export function multiMerge(pairs: any, callback: any) {
  return execute(
    () => {
      for (const [key, value] of pairs) writeRaw(key, mergeValues(readRaw(key), value));
    },
    callback,
    true,
    true,
  );
}
export function flushGetRequests() {}
export function useAsyncStorage(key: any) {
  return {
    getItem: () => getItem(key),
    setItem: (value: any) => setItem(key, value),
    mergeItem: (value: any) => mergeItem(key, value),
    removeItem: () => removeItem(key),
  };
}
const AsyncStorage = {
  getItem,
  setItem,
  removeItem,
  mergeItem,
  clear,
  getAllKeys,
  multiGet,
  multiSet,
  multiRemove,
  multiMerge,
  flushGetRequests,
  useAsyncStorage,
};
export default AsyncStorage;
