export const AFTER_FIRST_UNLOCK = 0;
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const ALWAYS = 2;
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 3;
export const ALWAYS_THIS_DEVICE_ONLY = 4;
export const WHEN_UNLOCKED = 5;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;

function unavailableError() {
  const error = new Error(
    '[react-native-weapp] expo-secure-store is unavailable: secure storage and authentication are not supported',
  );
  (error as any).code = 'ERR_SECURE_STORE_UNAVAILABLE';
  return error;
}

// Fail closed because WeChat has no equivalent secure-storage backend.
export function getItemAsync(key: any) {
  return Promise.reject(unavailableError());
}
export function setItemAsync(key: any, value: any) {
  return Promise.reject(unavailableError());
}
export function deleteItemAsync(key: any) {
  return Promise.reject(unavailableError());
}
export function getItem(key: any) {
  throw unavailableError();
}
export function setItem(key: any, value: any) {
  throw unavailableError();
}
export function isAvailableAsync() {
  return Promise.resolve(false);
}
export function canUseBiometricAuthentication() {
  return false;
}
export default {
  getItemAsync,
  setItemAsync,
  deleteItemAsync,
  getItem,
  setItem,
  isAvailableAsync,
  canUseBiometricAuthentication,
  AFTER_FIRST_UNLOCK,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  ALWAYS,
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  ALWAYS_THIS_DEVICE_ONLY,
  WHEN_UNLOCKED,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
