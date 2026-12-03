Page({
  data: { count: 0, width: null },
  increment() { this.setData({ count: this.data.count + 1 }); },
  readWidth() { this.setData({ width: wx.getWindowInfo().windowWidth }); },
});
