# 实验性静态岛

默认关闭。微信构建可在 `weapp.config.mjs` 中设置 `renderOptimization: { staticIslands: true }`，为部分结构稳定的 `View` / `Text` 子树生成专用 WXML。React 仍正常运行，动态文本和样式仍由运行时计算；无法静态确认或运行时不匹配的结构回退到通用模板。Web 构建不启用该转换。

首版只处理项目内可确认来自 `react-native` 的直接 `View` / `Text` 导入；事件、引用、其他属性、复杂子组件、条件和循环等不在岛内编译。此功能尚需微信开发者工具和 iOS/Android 真机的完整验证，不能假设一定更快。方案与验收范围见 [`docs/rendering-optimization-spec.md`](rendering-optimization-spec.md)。

在本仓库根目录运行 `node dist/cli.js weapp.static-islands.config.mjs` 构建验证页，在微信开发者工具导入 `dist-weapp-static-islands/`，依次切换文本、宽度及点击计数，再进入列表与深层视图页验证。以 `STATIC_ISLANDS=false` 运行同一命令可构建 `dist-weapp-static-baseline/` 对照版本。需要真实 AppID 时，在命令前设置 `WEAPP_APPID`；真机验证需要用户自行在开发者工具中操作，本命令不会上传。

验证页可额外设置 `RENDER_METRICS=true`，将最多 10000 条本地统计记录保存在 `wx.__rnWeappMetricRecords`；在调试器中读取或将数组长度置零，不会自动上传。两组构建须使用相同的埋点设置；统计不包含业务值，且不代表屏幕绘制耗时。例如在仓库根目录构建两组：

```sh
RENDER_METRICS=true WEAPP_APPID=你的AppID node dist/cli.js weapp.static-islands.config.mjs
STATIC_ISLANDS=false RENDER_METRICS=true WEAPP_APPID=你的AppID node dist/cli.js weapp.static-islands.config.mjs
```

在同一真机上交替测试两组，记录微信版本、基础库、设备、操作结果及性能工具的首屏和交互耗时；iOS 和 Android 分别记录。真机数据不可由模拟器或 Node 基准代替。

在本仓库根目录可运行 `node --import tsx scripts/benchmark-rendering.ts --mode compare --iterations 100` 交错采集两组数据，也可选择 `--mode baseline` 或 `--mode optimized`。报告来自 Node 模拟环境，`setData` 字节为 JSON 估算，不代表微信实际渲染或真机性能。场景、计时边界及已采集数据见[渲染性能基线](rendering-baseline.md)。

调试构建可单独设置 `renderOptimization: { metrics: true }`，并在页面模块加载时设置 `wx.__rnWeappMetrics = (record) => { /* 本地记录 */ }`。记录包括 `react-render`（React Profiler 的子树 render/reconciliation 耗时和 mount/update 阶段）、commit 序列化耗时和节点数、静态岛校验耗时与回退原因、diff 耗时，以及页面/分段 `setData` 路径数和 JSON UTF-8 字节估算，不包含文本、样式或数据值；不会自动上传。开启 metrics 的微信构建使用固定版本 reconciler 的 profiling 变体，普通构建和 Web 不受影响。Profiler 时间包含 render 阶段宿主工作，不包含序列化、diff、事件处理、commit effect 或屏幕绘制；埋点与 profiling 都会增加开销，默认关闭。
