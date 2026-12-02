let remembered = null;
export function setBackgroundColorAsync(color) {
  remembered = color;
  if (typeof wx !== 'undefined' && typeof wx.setBackgroundColor === 'function') {
    try {
      wx.setBackgroundColor({ backgroundColor: color, backgroundColorTop: color, backgroundColorBottom: color });
    } catch { /* noop */ }
  }
  return Promise.resolve();
}
export function getBackgroundColorAsync() {
  return Promise.resolve(remembered);
}
export function setUserInterfaceStyleAsync() {
  return Promise.resolve();
}
export default { setBackgroundColorAsync, getBackgroundColorAsync, setUserInterfaceStyleAsync };
