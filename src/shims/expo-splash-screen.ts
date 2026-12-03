export function preventAutoHideAsync() {
  return Promise.resolve(true);
}
export function hideAsync() {
  return Promise.resolve();
}
export function hide() {}
export function setOptions() {}
export const SplashScreenOptions: Record<string, any> = {};
export default { preventAutoHideAsync, hideAsync, hide, setOptions };
