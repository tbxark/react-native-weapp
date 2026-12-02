export const AFTER_FIRST_UNLOCK = 0;
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const ALWAYS = 2;
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 3;
export const ALWAYS_THIS_DEVICE_ONLY = 4;
export const WHEN_UNLOCKED = 5;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;

const prefix = 'rnw-secure:';
const memory = new Map();
let warned = false;

function store() {
  return typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function' ? wx : null;
}
function read(key) {
  const target = store();
  if (!target) return memory.has(key) ? memory.get(key) : null;
  const value = target.getStorageSync?.(prefix + key);
  return value === '' || value == null ? null : value;
}
function write(key, value) {
  if (!warned) {
    warned = true;
    console.warn('[react-native-weapp] expo-secure-store on WeChat is backed by plain mini-program storage and is NOT encrypted');
  }
  const target = store();
  if (!target) memory.set(key, value);
  else target.setStorageSync?.(prefix + key, value);
}

export function getItemAsync(key) {
  return Promise.resolve(read(key));
}
export function setItemAsync(key, value) {
  write(key, value);
  return Promise.resolve();
}
export function deleteItemAsync(key) {
  const target = store();
  if (!target) memory.delete(key);
  else target.removeStorageSync?.(prefix + key);
  return Promise.resolve();
}
export function getItem(key) {
  return read(key);
}
export function setItem(key, value) {
  write(key, value);
}
export function isAvailableAsync() {
  // The WeChat fallback below is plain storage, so it must not report secure
  // storage as available. Callers can still explicitly use the degraded API.
  return Promise.resolve(false);
}
export function canUseBiometricAuthentication() {
  return false;
}
export default {
  getItemAsync, setItemAsync, deleteItemAsync, getItem, setItem, isAvailableAsync, canUseBiometricAuthentication,
  AFTER_FIRST_UNLOCK, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, ALWAYS, WHEN_PASSCODE_SET_THIS_DEVICE_ONLY, ALWAYS_THIS_DEVICE_ONLY, WHEN_UNLOCKED, WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
