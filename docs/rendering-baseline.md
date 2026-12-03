# 渲染性能基线（P1-1）

采集日期：2026-12-03。代码基于 `d5f2d82` 加本阶段改动，尚未进行 P1-2 优化。以下全部为 **Node VM 模拟数据，不是微信开发者工具或真机性能**；iOS、Android 真机均未验证。

## 环境与复现

- macOS Darwin 27.2.0，arm64；Node v26.14.0，V8 14.6.202.34-node.58。
- React 19.3.0、react-reconciler 0.34.0、rolldown 1.2.19。
- `package-lock.json` SHA-256：`3bb2cf77b5c6efaea08c9d6628e7445a7d822b82e926d9be909cd33889e16c9b`。
- 源码与基准脚本/fixture SHA-256：`0534af47f68c6718a04c8494cbf071e0a3408ce4c4063f72abbf8d36df345bfe`。脚本在运行前后检查源码和锁文件；发生变化则丢弃结果。
- 本次原始 JSON 保存在采集机器的 `/tmp/rnw-plan-p1-1-baseline.json`，不上传；复现命令可生成新的完整原始样本。

```sh
npm run build
node --import tsx scripts/benchmark-rendering.ts --mode compare --iterations 100 --warmup 10 --build-samples 5 --build-warmup 2 --instrumentation both > /tmp/rnw-rendering-baseline.json
```

每个场景、每组埋点设置分别预热 10 对、保留 100 对样本；偶数对 baseline 先运行，奇数对 optimized 先运行。baseline 关闭静态岛，optimized 开启静态岛，两者使用相同 fixture、独立构建和 VM。每次创建新 Page，但复用已加载的 bundle/VM，不是进程冷启动。构建各预热 2 次、采样 5 次；构建组依次运行，不能当作随机交错的构建比较。metrics on/off 两组也依次运行，只有每组内部的静态岛对照交错运行。

## 测量边界

- `reactRenderMsPerCommit`：metrics 开启时使用 production-profiling reconciler，根 `Profiler.actualDuration` 记录子树 render/reconciliation，含 render 阶段宿主工作；不是仅用户组件函数耗时。原始记录仅有阶段枚举和数值，不含 props。
- `serializationMsPerCommit`：`resetAfterCommit` 内序列化耗时；与 React 渲染计时分开。`diffMsPerCall` 是每次页面/segment diff 耗时。报告另有各阶段每样本累计值。
- `setData` 路径数、字节数分别按 page/segment 统计；字节为 `JSON.stringify(patch)` 的 UTF-8 长度估算，不是实际桥接流量。路径来自现有数值埋点，并与 fake Page/Component 收到的补丁逐项校验。
- `endToEndMs` 使用真实 `performance.now()`，覆盖调用、React、序列化、diff、fake 补丁深拷贝、segment 同步及 6 轮微任务；不含截图、屏幕绘制、布局测量或断言。Profiler 不包含序列化、diff、事件处理、commit effects 或绘制。各阶段不能简单相加成端到端时间。
- metrics/profiling 自身有开销。关闭埋点的端到端值用于判断总体成本，不能与开启埋点的各阶段值混用。
- 动画只将 VM 的 `Date.now/setTimeout/clearTimeout` 替换成确定性帧时钟；`performance.now` 仍测真实 CPU 时间。实际执行 `Animated.timing` / `useAnimatedValue` JS 驱动，先运行一个不计入测量的 tick 建立起点，再运行 60 × 16ms（duration 960ms）。不是 60 次手动 `setValue`，也不是等待真实 960ms。
- 普通场景不推进 VM 定时器，列表延迟批次不会意外触发；每个样本卸载并清除定时器。报告不保存文本、样式、补丁值或用户数据，不自动上传。

## 场景

- `large-tree`：顶层状态重新执行 1000 行非 memo 的 View/Text，固定样式，仅改变顶部标签；检查全部行顺序、宿主 ID 和固定子树快照保持一致。
- `keyed-list`：1000 行非窗口化稳定 key 列表；在 500 处插入、删除，再交换 500/501，检查精确顺序、保留宿主 ID 和子树。
- `frequent-text`：60 次独立事件，每次 flush，验证 60 个不同文本与最终值。
- `animation-60`：60 次真实 JS 动画 tick，每帧验证 opacity/translateX、独立 commit/补丁及最终样式；另验证卸载取消重启动画。
- 保留静态文本、运行时回退、动态样式、窗口列表，以及模板边界前/边界上/边界后/多段深树。列表数据 100 项、初始 8 项、windowSize 1、行高 100、视口高 667；只测立即窗口变化，不伪造 selector 布局。

## 关闭静态岛、开启埋点：所有阶段

每格为 **p50/p95**；时间单位 ms，路径与字节为每样本累计值。`updates` / `frames` 行是 60 次更新累计，其他行为单次操作。各时间分位数独立计算。ID 计数器跨样本递增，首屏字节可能因 ID 位数变化而不同。

| 场景/阶段 | React ms | serialize ms | diff ms | page 路径 | page 字节 | segment 路径 | segment 字节 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| static-text/initial | 0.137/0.178 | 0.015/0.024 | 0.001/0.001 | 1/1 | 2152/2168 | 0/0 | 0/0 |
| static-text/update | 0.115/0.152 | 0.012/0.023 | 0.009/0.015 | 1/1 | 87/87 | 0/0 | 0/0 |
| fallback/initial | 0.071/0.089 | 0.007/0.009 | 0.001/0.001 | 1/1 | 1197/1197 | 0/0 | 0/0 |
| fallback/empty | 0.057/0.075 | 0.006/0.007 | 0.004/0.006 | 1/1 | 59/59 | 0/0 | 0/0 |
| fallback/array | 0.057/0.074 | 0.007/0.009 | 0.005/0.006 | 2/2 | 322/322 | 0/0 | 0/0 |
| fallback/restore | 0.057/0.075 | 0.006/0.008 | 0.004/0.006 | 1/1 | 164/164 | 0/0 | 0/0 |
| dynamic-style/initial | 0.075/0.091 | 0.007/0.010 | 0.001/0.001 | 1/1 | 1307/1307 | 0/0 | 0/0 |
| dynamic-style/theme | 0.063/0.076 | 0.006/0.007 | 0.005/0.006 | 2/2 | 383/383 | 0/0 | 0/0 |
| dynamic-style/unit | 0.062/0.074 | 0.006/0.007 | 0.004/0.005 | 2/2 | 387/387 | 0/0 | 0/0 |
| dynamic-style/restore | 0.062/0.070 | 0.006/0.006 | 0.004/0.005 | 2/2 | 385/385 | 0/0 | 0/0 |
| list/initial | 0.603/0.697 | 0.042/0.051 | 0.001/0.001 | 1/1 | 8489/8489 | 0/0 | 0/0 |
| list/scroll-reuse | 0.259/0.303 | 0.024/0.028 | 0.008/0.012 | 9/9 | 6214/6214 | 0/0 | 0/0 |
| list/scroll-far | 0.381/0.423 | 0.033/0.035 | 0.007/0.009 | 9/9 | 6136/6136 | 0/0 | 0/0 |
| list/insert | 0.493/0.543 | 0.034/0.037 | 0.009/0.011 | 8/8 | 5984/5984 | 0/0 | 0/0 |
| list/remove | 0.488/0.543 | 0.033/0.037 | 0.008/0.011 | 8/8 | 5984/5984 | 0/0 | 0/0 |
| list/scroll-back | 0.368/0.409 | 0.032/0.035 | 0.003/0.005 | 1/1 | 6224/6224 | 0/0 | 0/0 |
| large-tree/initial | 23.210/24.256 | 2.240/3.514 | 0.002/0.004 | 1/1 | 553604/553604 | 0/0 | 0/0 |
| large-tree/update | 21.443/23.787 | 1.933/3.148 | 1.277/2.716 | 1/1 | 56/56 | 0/0 | 0/0 |
| keyed-list/initial | 23.294/24.291 | 2.256/2.606 | 0.002/0.005 | 1/1 | 555194/555194 | 0/0 | 0/0 |
| keyed-list/insert | 21.558/24.233 | 1.942/2.244 | 0.019/0.038 | 1/1 | 555565/555565 | 0/0 | 0/0 |
| keyed-list/remove | 20.810/22.881 | 1.959/2.244 | 0.007/0.012 | 1/1 | 555013/555013 | 0/0 | 0/0 |
| keyed-list/reorder | 20.675/23.198 | 1.970/2.142 | 1.317/1.959 | 2/2 | 1157/1157 | 0/0 | 0/0 |
| frequent-text/initial | 0.049/0.063 | 0.007/0.009 | 0.001/0.001 | 1/1 | 821/821 | 0/0 | 0/0 |
| frequent-text/updates | 2.135/2.193 | 0.292/0.302 | 0.211/0.219 | 60/60 | 3231/3231 | 0/0 | 0/0 |
| animation-60/initial | 0.077/0.106 | 0.007/0.010 | 0.001/0.001 | 1/1 | 1059/1059 | 0/0 | 0/0 |
| animation-60/frames | 1.022/1.089 | 0.171/0.185 | 0.130/0.138 | 60/60 | 10607/10607 | 0/0 | 0/0 |
| deep-before/initial | 0.197/0.219 | 0.016/0.020 | 0.001/0.001 | 1/1 | 3332/3332 | 0/0 | 0/0 |
| deep-before/update | 0.153/0.183 | 0.015/0.019 | 0.010/0.012 | 1/1 | 207/207 | 0/0 | 0/0 |
| deep-boundary/initial | 0.227/0.247 | 0.019/0.024 | 0.001/0.001 | 1/1 | 3528/3528 | 1/1 | 409/409 |
| deep-boundary/update | 0.173/0.185 | 0.018/0.020 | 0.014/0.020 | 0/0 | 0/0 | 1/1 | 51/51 |
| deep-after/initial | 0.242/0.254 | 0.019/0.021 | 0.001/0.001 | 1/1 | 3519/3519 | 1/1 | 611/611 |
| deep-after/update | 0.182/0.188 | 0.019/0.020 | 0.014/0.015 | 0/0 | 0/0 | 1/1 | 63/63 |
| deep-nested/initial | 0.531/0.551 | 0.032/0.035 | 0.001/0.001 | 1/1 | 3519/3519 | 2/2 | 4111/4111 |
| deep-nested/update | 0.333/0.349 | 0.031/0.033 | 0.024/0.027 | 0/0 | 0/0 | 1/1 | 87/87 |

## 关闭埋点：主要工作负载端到端

同样为 p50/p95 ms；每组 n=100，未开启静态岛。

| 场景/阶段 | 端到端 ms |
| --- | ---: |
| large-tree/initial | 28.754/29.598 |
| large-tree/update | 23.979/25.673 |
| keyed-list/initial | 28.851/29.836 |
| keyed-list/insert | 26.479/27.817 |
| keyed-list/remove | 26.335/27.398 |
| keyed-list/reorder | 24.106/25.636 |
| frequent-text/updates（60 次累计） | 2.988/3.088 |
| animation-60/frames（60 帧 CPU 累计） | 1.912/2.041 |

## 静态岛对照与构建

关闭埋点的产物：baseline JS 201965 B、WXML 90146 B、总计 294860 B；optimized JS 202994 B、WXML 93323 B、总计 299066 B。开启埋点的构建耗时 p50/p95：baseline 46.032/48.753ms，optimized 48.008/48.760ms；这不是关闭埋点的构建速度。

静态文本首屏 page 字节 p50 从 2152 降到 1820，单次更新从 87 降到 72；窗口列表首屏从 8489 降到 7689。动态样式 theme 更新反而从 383 增到 392。关闭埋点的成对端到端差值（optimized−baseline）p50/p95：静态文本首屏 +0.006/+0.033ms，更新 −0.000/+0.018ms；列表滚动复用 −0.008/+0.047ms。不能据此宣称全面加速或扩大静态岛支持范围，默认继续关闭。

## 后续优化依据与验证状态

1. 大树更新仅发送 56 B，但 React render/reconciliation 约 21.443ms；主要成本不是全量 `setData`。先评估可选编译器与样式缓存，不能把 diff 优化称作解决 React 重渲染。
2. keyed 中间插入/删除各发送约 555KB，重排已是 2 个下标、1157 B。P1-2 优先评估增长时仅发受影响下标；删除必须先确认微信数组缩短语义，不能直接发 `.length`。
3. 60 次文本和动画均产生 60 次独立 commit/补丁。此处动画总 CPU ms 不是 960ms 墙钟时长，更不是设备帧率。
4. 深层更新只写一个 segment，没有 page 写入；列表窗口每次 8–9 个路径。后续只在测到问题时更改 segment 合批/列表行为。
5. `npm test` 345 项通过，`npm run typecheck` 与三个示例构建通过。metrics 关闭的三个微信输出组与 P0 逐文件 SHA-256 相同；Web 显式关闭 metrics 后 `app.js` 因死代码消除变化，metrics 开/关 Web 字节一致。实际浏览器已验证宽度 140→220→140、onLayout 与深层点击。
6. 本地开发者工具只验证了 profiling 构建实际点击、mount/update 记录及计时为有限非负值，不将其数值写为基准。该临时项目没有编译出静态岛，不能算静态岛验收；完整开发者工具清单和真机数据仍未验证。所有临时验证均未上传、未发布。
