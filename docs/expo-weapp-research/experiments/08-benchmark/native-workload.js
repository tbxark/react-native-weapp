const rows = require('./rows');

Page({
  data: { count: 0, rows: [] },
  increment() {
    globalThis.expoWeappBenchmark?.begin('increment');
    this.setData({ count: this.data.count + 1 });
  },
  showList() {
    if (this.data.rows.length) return;
    globalThis.expoWeappBenchmark?.begin('show-list');
    this.setData({ rows });
  },
});
