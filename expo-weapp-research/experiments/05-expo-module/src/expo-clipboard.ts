declare const wx: {
  setClipboardData(options: {
    data: string;
    success(): void;
    fail(error: unknown): void;
  }): void;
};

export function setStringAsync(value: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    wx.setClipboardData({ data: value, success: () => resolve(true), fail: reject });
  });
}
