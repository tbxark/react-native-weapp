declare const wx: { getWindowInfo(): { windowWidth: number } };

export function readNativeWindow(): number {
  return wx.getWindowInfo().windowWidth;
}
