# 渲染性能基线（P1-1）

采集日期：2026-12-03。代码基于 `d5f2d82` 加本阶段改动，尚未进行 P1-2 优化。以下全部为 **Node VM 模拟数据，不是微信开发者工具或真机性能**；iOS、Android 真机均未验证。历史结果和 `package-lock.json` 哈希对应当时的提交；当前 workspace 基准使用 `pnpm-lock.yaml` 并覆盖六个包的源码和清单。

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

## P1-2：列表补丁与类名缓存

2026-12-03 使用相同命令、环境、锁文件与工作负载重新采集。新源码 SHA-256：`2e85ef358eabafc1aec575b79bd0196fb218b933849e34df229f1eae88531d41`；原始 JSON 位于采集机器的 `/tmp/rnw-plan-p1-2-optimized.json`。两次运行**没有交错配对旧/新代码**，系统负载未严格控制；以下耗时只是观测值，不是统计显著性或设备加速证明。脚本的 compare 仍指每次运行内部的静态岛开/关，而非 P1-2 前/后。

实现边界：

- 单次遍历按宿主 ID 比较下标；不变引用直接跳过，新/移动条目整体发送，同 ID 条目仍细粒度 diff。不再单独用 `every` 扫描追加前缀，不引入额外哈希状态。
- 长度至少 16 且超过 75% 的下标为新增/不同 ID 时，回退整数组替换，并移除之前生成的该数组下属补丁，避免父子路径冲突。阈值是保守的条目比例，不是实际桥接字节模型或设备最优值。
- 所有数组缩短仍整数组替换；原生 Page 回调探针确认 `.length` 会把数组变成对象，详见[微信 API 验证](wx-api-verification.md#array-setdata-paths-2026-12-03)。不使用不可靠的 automator 代理结果。
- renderer 维护直接 onLayout 子节点数，仅在相关属性、插入、删除或移动变化时重建 `cls`；dirty 祖先复用已有类名与属性/样式引用，避免重复 `children.some`、临时数组和 join。序列化快照仍保持不可变，没有跳过必要的 React 更新。

### 桥接数据（关闭静态岛、开启埋点，n=100）

下表前/后分别是 P1-1 / P1-2 的每样本 p50；这些场景的字节与路径 p95 与 p50 相同。调用次数均未增加。

| 场景/阶段 | page 字节：前→后 | page 路径：前→后 | page 调用：前→后 |
| --- | ---: | ---: | ---: |
| large-tree/update | 56→56 | 1→1 | 1→1 |
| keyed-list/insert | 555565→289581 | 1→501 | 1→1 |
| keyed-list/remove | 555013→555013 | 1→1 | 1→1 |
| keyed-list/reorder | 1157→1157 | 2→2 | 1→1 |
| frequent-text/updates | 3231→3231 | 60→60 | 60→60 |
| animation-60/frames | 10607→10607 | 60→60 | 60→60 |
| list/scroll-reuse | 6214→6214 | 9→9 | 1→1 |
| list/scroll-far | 6136→6136 | 9→9 | 1→1 |

中间插入字节减少约 **47.9%**，代价是同一次调用中从 1 个全数组路径变为 501 个条目路径；**不是路径数也下降**。原基线已只有 1 条路径，任何可见更新至少需要 1 条；2026-12-03 用户确认接受字节优先及上述路径增加，不能声称两项同时下降。删除受微信缩短语义限制，数据量没有下降；相邻重排原本就是两个条目，保持不变。不能为了让删除基准变绿而发无效截断补丁。deep-nested 更新仍为 page 0 次、segment 1 次/1 路径/87 B，没有父级级联。

### CPU 耗时观测（p50/p95 ms，每组 n=100）

各列前→后；serialize/diff 为 metrics on 的每样本累计，端到端为 metrics off。文本和动画行都是 60 次累计。

| 场景/阶段 | serialize 前→后 | diff 前→后 | 端到端前→后 |
| --- | ---: | ---: | ---: |
| large-tree/update | 1.933/3.148→1.366/1.520 | 1.277/2.716→1.200/2.485 | 23.979/25.673→23.636/25.644 |
| keyed-list/insert | 1.942/2.244→1.395/2.804 | 0.019/0.038→0.742/0.872 | 26.479/27.817→25.341/27.227 |
| keyed-list/remove | 1.959/2.244→1.381/1.557 | 0.007/0.012→0.006/0.012 | 26.335/27.398→25.425/26.935 |
| keyed-list/reorder | 1.970/2.142→1.413/1.663 | 1.317/1.959→1.223/1.973 | 24.106/25.636→23.425/24.847 |
| frequent-text/updates | 0.292/0.302→0.209/0.216 | 0.211/0.219→0.209/0.217 | 2.988/3.088→2.838/3.131 |
| animation-60/frames | 0.171/0.185→0.138/0.145 | 0.130/0.138→0.120/0.125 | 1.912/2.041→1.772/1.858 |

缓存类名后序列化观测值下降，但插入的 diff 耗时上升，因为现在计算受影响条目而不是立即整体替换。大树 React 渲染 p50 前/后仍为 21.443/21.268ms，说明 React 重执行问题没有被本项解决。真机桥接成本、500 路径的实际渲染效果与 iOS/Android 性能仍未验证；不能从 Node 数据推导设备收益。

## P1-3：样式缓存与编译器可行性

### 有界标量样式缓存

2026-12-03，基于 `b6ef77e`；环境和锁文件与前述相同。先在临时原型确认重复转换有收益，再在 `src/components/styles.ts` 的公共转换器缓存，覆盖 View/Text 等组件的调用，无需给原本可直接调用的组件加入 React hook。

每次仍 flatten 样式数组、合并 defaults 并处理 flex 特例；按有序标量条目生成查询键，再浅比较条目以避免 JSON 中 null/undefined 等键碰撞。最多保留 64 个快照，满时淘汰最早加入项；不保留原样式对象、不冻结 `StyleSheet.create` 返回值、不跳过 React render。嵌套对象/数组、非有限数值等不缓存，所以 transform、shadow、gradient、filter 和语义颜色的原地修改仍转换；defaults、删除属性、数组替换和属性顺序变化仍生效。

配对微基准从 git 读取旧转换器，与当前转换器分别以同一 TypeScript 版本转换并运行在独立 VM；先逐项比较 CSS，再交错执行旧/新代码。每场景预热 10 对、保留 100 对，每样本 2000 次转换，单位 px。两组共用相同的合成样式输入，缓存和 JIT 为热状态；计时含样式 fixture 生成与转换，不含 CSS 等价断言，也不是设备渲染时间。原始记录在 `/tmp/rnw-plan-p1-3-styles.json`。

```sh
node --import tsx scripts/benchmark-styles.ts --baseline-ref b6ef77e --iterations 100 --warmup 10 --conversions 2000 > /tmp/rnw-style-cache.json
```

旧/新样式源码 SHA-256：`4e92fe2593ff41f9a4f3e419c1f3ed170397a5a62d89e6c58e9a1afbe27aadc7` / `9776d24e83e8b1f05f2d9ab7169c6a2cee7e60f2af8b0e47428b93f3ec79a12d`；微基准脚本 SHA-256：`b98edf5d17dcabf39b26bff88137ef78c4ee5fc6fb47586e9ff634ed2c3cc8c5`。运行前后校验当前源码、脚本和锁文件未变。

| 场景（2000 次转换） | 旧 p50/p95 ms | 新 p50/p95 ms | 配对新−旧 p50/p95 ms |
| --- | ---: | ---: | ---: |
| 相同引用的行/文本样式 | 17.971/18.351 | 5.010/5.136 | −12.968/−12.501 |
| 相同内容的新内联对象 | 18.001/18.358 | 5.047/5.105 | −12.954/−12.616 |
| 标量原地修改、5 个值循环 | 18.636/18.992 | 5.137/5.255 | −13.493/−13.331 |
| 200 个独特样式循环、缓存失效 | 18.838/19.437 | 22.209/22.863 | +3.419/+4.404 |
| 嵌套 transform 原地修改、不缓存 | 22.367/22.740 | 24.339/25.110 | +1.975/+2.519 |

**缓存失效和嵌套样式存在额外开销，不是所有样式都加速。** 这里的 VM 微基准与临时 Node 原型计时边界不同，不混用数值。

### 完整工作负载观测

使用本文件开头的完整渲染命令分别采集 `/tmp/rnw-plan-p1-3-before.json`、`/tmp/rnw-plan-p1-3-after.json`。源码哈希分别为 `35d24bcf68dccfb3b33302b406c45047d5effa9489f05e92997153c8a6196a80` / `11f1c4601d62732dec16a8fd2957efcf0d0b94291cec9384aae97038463f6985`。这两次完整运行不是旧/新交错配对，机器负载未严格控制；不能将其差值写成统计显著性或真机收益。compare 模式仍只对每次运行内部的静态岛开/关交错配对。

下表关闭静态岛，每组 n=100；React 为 metrics on 的每样本累计，端到端为 metrics off，均为 p50/p95 ms。文本/动画行为 60 次累计。

| 场景/阶段 | React 前→后 | 端到端前→后 |
| --- | ---: | ---: |
| large-tree/update | 21.391/23.968→6.991/9.108 | 23.602/25.526→9.787/11.249 |
| keyed-list/insert | 22.755/24.280→6.921/9.227 | 25.426/26.899→11.107/12.835 |
| keyed-list/remove | 22.734/24.416→6.899/8.429 | 25.941/27.083→11.476/13.009 |
| keyed-list/reorder | 22.137/23.764→7.015/8.244 | 23.678/25.265→9.850/11.658 |
| frequent-text/updates | 2.130/2.300→0.742/0.769 | 2.774/2.891→1.497/1.551 |
| animation-60/frames | 1.030/1.131→1.095/1.162 | 1.761/1.827→1.907/2.366 |
| deep-nested/update | 0.332/0.355→0.128/0.139 | 0.393/0.430→0.186/0.206 |

136 组阶段（含首屏、静态岛开/关、metrics on/off）的全部样本节点数、岛/segment 数、可见/复用行数及 Page/segment 的字节和路径数组逐项一致。large-tree 更新仍为 1 路径/56 B；中间插入仍为 501 路径/289581 B；动画仍为 60 次调用/60 路径/10607 B；deep-nested 更新仍只写 1 个 segment，不写 Page。样式缓存减少重复转换，并没有减少 React commit 或动画桥接次数。

`npm test` 378 项、`npm run typecheck`（含新增微基准）、`npm run test:types` 和三个示例构建通过。实际浏览器验证相同引用的标量/transform/阴影修改、删除宽度、替换样式数组条目、文本截断添加/移除，以及 Showcase 的 onLayout 140→220→140 和深层点击；无浏览器异常。微信开发者工具及 iOS/Android 真机上的本项收益仍 **未验证**，未上传或发布。

### React Compiler：隔离可行性验证

在独立临时目录安装 `@babel/core@7.29.17` 与 `babel-plugin-react-compiler@1.0.0`，使用本仓库钉死的 React 19.3.0、reconciler 0.34.0、rolldown 1.2.19；未增加仓库依赖或 `reactCompiler` 配置。`node /private/tmp/rnw-react-compiler-spike.pk5l67/spike.mjs` 已独立复跑，证据位于该目录的 `results.json`，不是可发布实现。

- Rolldown 的 pre transform 可先用 Babel 编译应用 TS/JSX，再保留语法给内建 lowering；`configFile: false` / `babelrc: false` 未执行应用 Babel 配置，不继承 Metro/Expo preset。
- `target: '19'` 会导入 `react/compiler-runtime`。**仅沿用当前 React 映射会构建失败**；临时加入指向钉死 React 的精确映射后，reconciler 挂载和状态 0→1 通过，Web jsdom 的状态 0→1 也通过。无需额外 `react-compiler-runtime` 包。
- `.weapp.*` → `.native.*` → 通用扩展顺序保持。TS、TSX、JSX 能编译；`.js` 内 JSX 在原管线也会失败，临时显式改 `moduleType` 才通过，不能把它当作既有保证或顺带改变输入接受范围。
- 只处理应用真实路径、排除依赖和运行时，Flow 依赖仍以原硬错误和 alias/exclude 指引失败；`expo-constants` shim 可用。一个简单静态岛 fixture 在两种转换顺序均能构建，**不等于完整静态岛差分验收**。
- 如后续用户同意接入，需默认关闭、保护 compiler-runtime 固定映射、按真实路径过滤应用源文件、lazy-load Babel 7 桥接并补完整集成/差分测试。Babel 7 避免提高当前 Node 最低版本；编译器收益、广泛 Expo 应用和真机行为均未验证。

以上是接入前的隔离实验，不代表功能交付。参考 [React 安装](https://react.dev/learn/react-compiler/installation)、[target](https://react.dev/reference/react-compiler/target)、[Rolldown 插件 API](https://rolldown.rs/apis/plugin-api)、[Babel API](https://babeljs.io/docs/babel-core)、[Expo 指引](https://docs.expo.dev/guides/react-compiler/)。

### React Compiler：可选接入

按用户选择新增 `reactCompiler: true`，默认关闭，编译小程序与 Web 的应用源文件；使用 Babel 7.29.17、React Compiler 1.0.0、React 19.3.0，静态岛预处理先执行。应用 Babel 配置、依赖、库自身、生成目录及指向目录外的符号链接不参与转换；Babel 不支持的语法交回 Rolldown 原路径，Flow 和普通 `.js` JSX 的既有边界不变。详见[配置说明](expo-integration.md#2-配置共享页面)。

Node 集成测试比较默认/显式关闭、启用和启用静态岛：TS、TSX、JS 和 JSX 组件的稳定子树在启用后被缓存，依赖组件仍按原样重渲染；双端更新、静态岛的动态回退与恢复、Expo Constants、平台扩展顺序、包外 CLI 副本及 compiler-runtime 的固定映射均有回归。仓库外临时预览在真实浏览器中点击两次，状态从 0 到 2，React Native 顶层与深路径的 `Platform` 身份一致，未见控制台错误；截图 `/tmp/rnw-plan-compiler-preview.png` 只保存在本机。另在 Node 26 的隔离副本中用 `npm ci --install-links` 安装 Expo SDK 58 示例，确认实际解析 Babel 7.29.17，开启编译器与静态岛构建小程序/兼容层 Web，并完成原生 Expo Web 导出和示例类型检查；示例依赖审计仍报告原有 3 项中危告警。其他完整 Expo 应用、微信开发者工具及 iOS/Android 真机行为仍 **未验证**，没有上传或发布。

#### Node VM 配对基准（编译器关→开）

2026-12-03，Node 26.14.0，使用相同 fixture/工作区、`pnpm-lock.yaml` SHA-256 `e8d9adb423a637f9ed30f725e4e17c33a0deb75ac378b72f80a2f8c82d43ac4e`，`--mode compare --comparison react-compiler --iterations 100 --warmup 10 --build-samples 5 --build-warmup 2 --instrumentation both`；原始 JSON 为 `/tmp/rnw-react-compiler-paired.json`。基线关闭编译器与静态岛，实验组只开启编译器。每场景 100 对样本交错运行，下表为 p50（`large-tree/update` 同时给出 p95 于括号）。构建 5 次顺序执行、未随机交错，构建耗时不能作为编译器开销的统计结论；字节为 JSON UTF-8 估计，不是微信桥接字节。

| 场景/阶段 | React ms 关→开 | serialize ms | diff ms | 端到端 ms | page 字节 | page 路径 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| large-tree/update | 7.217/9.454→0.042/0.129 | 1.347→0.450 | 1.063→0.011 | 11.709/13.930→1.248/1.552 | 56→56 | 1→1 |
| frequent-text/updates（60 次） | 0.754→0.451 | 0.204→0.149 | 0.209→0.149 | 2.051→1.601 | 3231→3231 | 60→60 |
| static-text/update | 0.041→0.024 | 0.008→0.005 | 0.008→0.005 | 0.093→0.068 | 87→87 | 1→1 |
| keyed-list/insert | 7.087→7.215 | 1.358→1.339 | 0.690→0.690 | 16.038→16.205 | 289581→289581 | 501→501 |
| animation-60/frames（60 次） | 1.103→1.103 | 0.137→0.138 | 0.121→0.121 | 2.544→2.540 | 10607→10607 | 60→60 |
| deep-nested/update | 0.127→0.124 | 0.021→0.019 | 0.024→0.023 | 0.217→0.212 | 0/0 | 0/0（segment 1 次） |

编译器把不依赖更新状态的千行子树缓存下来，`large-tree/update` 的 React 渲染、序列化、diff 和端到端均明显下降，高频文本也有收益；`keyed-list/insert` 每次列表内容变化，没有可复用的父级缓存，观测值基本不变。构建 JS 从 206651 增至 211519 字节（约 +2.4%），WXML/WXSS 不变；由于构建样本未交错，不能断言固定开销比例。初始挂载普遍略慢（如 large-tree 9.503→9.684 ms React）。上述是 Node VM + fake `wx`/`Page` 的模拟数据，不包含屏幕绘制，也不证明微信开发者工具或 iOS/Android 真机帧率、包体预算或复杂应用的收益。

## P1-5：原生动画评估与 JS 回退

结论：transform/opacity 的单次 timing 可以描述为平台动画，但尚未证明停止读值、重启及样式所有权与现有 Animated 等价。本阶段交付可行性评估和回退回归测试，**未接入原生驱动**。`useNativeDriver: true` 当前与 false 使用同一 JS 路径；Web 预览也不切换驱动，60 帧场景仍为 60 次 `setData` / 10607 B，不能声称桥接次数或真机帧率改善。

### 平台能力与语义缺口

2026-12-03 核对官方文档：

- [wx.createAnimation](https://developers.weixin.qq.com/miniprogram/dev/api/ui/animation/wx.createAnimation.html) 支持 duration/delay，timingFunction 文档列出 linear、ease、ease-in、ease-in-out、ease-out、step-start、step-end 七种字符串；不能直接传入当前 JS easing 函数。
- [Animation](https://developers.weixin.qq.com/miniprogram/dev/api/ui/animation/Animation.html) 提供 opacity、transform、step/export 等描述接口，未列出 stop、当前播放值或完成/取消回调。export 清理的是描述队列，不是已交给视图的播放；不能将再 export 或逻辑层计时器视作停止/完成证明。
- [NodesRef.fields](https://developers.weixin.qq.com/miniprogram/dev/api/wxml/NodesRef.fields.html) 从基础库 2.1.0 支持 computedStyle 当前样式查询。不能说微信完全无法读样式，但经 selector query 回调读取、冻结并转交 JS 并非现有同步 `stopAnimation(callback)` 的等价接口；查询期间的继续播放、transform 反解与实际开始时间仍需验证。
- CSS transition 可提交起点和终点，keyframes 可预声明，浏览器 Web Animations 还能读 currentTime/暂停。它们不自动解决样式覆盖：动画移除后会恢复底层样式，完成后也需持久化终值；浏览器能力不能直接作为微信保证。参考 [CSS Transitions](https://www.w3.org/TR/css-transitions-1/)、[CSS Animations](https://www.w3.org/TR/css-animations-1/)、[Web Animations](https://www.w3.org/TR/web-animations-1/)。

如果继续实现，首个候选仅限已挂载普通 View、单消费者/单写入者、有限数值端点、单次 linear timing、正 duration、非负 delay，以及 opacity 或单个二维 transform。CSS transition 需先确认起点已渲染再提交终点；wx animation 则需白名单属性和新描述对象。两者均需 Page/segment 写入确认、真实结束事件与运行代号，防止旧回调结束新动画；普通模板、静态岛、segment、Web 样式同步都要覆盖。不能只在 `Animated.timing` 加一个 wx 调用。

自定义 easing、spring/decay、tracking/组合/循环、布局样式、共享值、监听者及未验证宿主必须在启动前选择 JS 回退。正在运行的平台动画不能用逻辑层 elapsed-time 的估计值交接 JS；停止、setValue、替换动画和组件卸载必须先证明视觉值连续、只保留一个写入者、完成回调恰好一次（取消为 false），否则不应启用该路径。原生层级/同层渲染限制须按具体宿主验证，不推广普通 View 的结论。

### 已验证证据与未验证门槛

本机 macOS / Node 26.14.0，沿用前述锁定依赖；实验仅在 `/tmp/rnw-plan-native-animation-xRw1qp`，未改变生产动画代码或增加依赖。

| 证据 | 实际结果 | 不覆盖的范围 |
| --- | --- | --- |
| 隔离浏览器平台动画，960 ms linear，opacity 0.2→1 / translateX 0→120 | 暂停在 480 ms 为 0.6 / 60 px；直接 cancel 回到 0.2 / 0；读取计算样式、写入底层再 cancel 保留 0.6 / 60；自然结束为 1 / 120 | 非 RN 集成、非微信、非性能测量；暂停后的冻结不证明运动中无缝交接 |
| 真实公开 RN 入口编译的 Web fixture，`useNativeDriver: true` | 中途停止返回 0.403333…，视觉 opacity 同值，translateX 30.5 px、width 135.25 px；改用 JS 重启恢复 0.2 / 0 / 120，再次自然结束为 1 / 120 / 180；浏览器异常 0 | 证明现有 JS 回退可用，不证明原生驱动已实现 |
| `test/animated.test.ts` 两个新增回归 | true/false 的 61 次 timing 采样、offset、停止值、完成/取消一致；共享 opacity/transform/width、自定义 easing、替换动画及卸载订阅清理通过 | Node 调度和序列化，不是平台动画播放 |

截图在 `/tmp/rnw-plan-p1-5-css-animation.png`、`/tmp/rnw-plan-p1-5-rn-fallback.png`，均已查看。`npm test` 380 项、`npm run typecheck` 通过。

微信开发者工具及 iOS/Android 上的原生动画、实际中途停止/重启、setValue、延迟/零时长/重复终点、transform 顺序、页面隐藏、segment 回收、最终样式保持及回调时序均 **未验证**。后续必须用相同应用、同设备交错采集 JS/平台驱动的桥接调用/字节和 metrics off 帧表现；平台性能数据留给用户，不能用 Node 60 帧累计 CPU 或浏览器原型代替。没有上传或发布。

## P1-6：窗口化列表与 segment 合并复查

2026-12-03，基于 `232ff2d`，沿用 Node 26.14.0 / Darwin 27.2.0 arm64、React 19.3.0、reconciler 0.34.0、rolldown 1.2.19。生产列表、Page 和 segment 代码未改动；补充工作负载、断言与独立同轮 commit 回归，确认当前策略已经满足本次合并目标，不额外增加调度层。

```sh
npm run build
node --import tsx scripts/benchmark-rendering.ts --mode compare --iterations 100 --warmup 10 --build-samples 5 --build-warmup 2 --instrumentation both > /tmp/rnw-plan-p1-6-rendering.json
```

不要与会清理重建 `dist` 的 `npm test`/`npm run build` 并发执行基准。首次并发运行因产物暂时缺失失败，已丢弃；下述数据全部来自构建完成后重跑的 `status: ok` 记录。源码/fixture/基准脚本合并 SHA-256 为 `dda7683d49c778fab5ee784ee49d8119933a6a851ee5ee101e02b5716d87ffb9`，锁文件为前述 `3bb2cf77…`，测量前后检查未变。

### 窗口滚动的桥接量

合成 100 项、固定项高 100 px、初始 8 项、windowSize 1、maxToRenderPerBatch 100；Node 不伪造 selector measurement，使用 667 px 回退视口。延迟补窗为 100000 ms，本场景不推进定时器，覆盖立即可见窗口，不代表长时间滚动/后台补窗/真实 viewability 测量。顺序为 500→510→3000 px，再在当前窗口插入/移除头部数据，最后回到 0。

下表每组 n=100，全部样本的计数与字节一致；前→后是**同版本静态岛关→开**，不是本阶段新增性能优化。字节为 JSON UTF-8 估计，不是实际微信桥接字节。

| 阶段 | 挂载/复用项 | Page 调用/路径 | Page 字节关→开 | segment 调用 |
| --- | ---: | ---: | ---: | ---: |
| 首屏 | 8/0 | 1/1 | 8489→7689 | 0 |
| 0→500 | 7/3 | 1/9 | 6214→5514 | 0 |
| 500→510，同窗口 | 7/7 | 0/0 | 0→0 | 0 |
| 510→3000 | 7/0 | 1/9 | 6136→5436 | 0 |
| 插入头部数据 | 7/6 | 1/8 | 5984→5284 | 0 |
| 移除头部数据 | 7/6 | 1/8 | 5984→5284 | 0 |
| 回到 0 | 7/0 | 1/1 | 6224→5524 | 0 |

每步校验项顺序、稳定 key 的宿主 ID 与复用子树；同窗口仍有 React commit（滚动位置状态变化），但不变宿主快照没有穿过桥接层。不能把零 `setData` 写成零 React 工作，也不能把窗口化样本当作 1000 项未窗口化数组插入结果。

### 独立深层分支与同轮提交

两个深度 34 的分支共 4 个 segment（每个分支有祖先和叶级 segment）。基准依次只更新左分支、同时更新两分支、一次点击中连续三次函数式更新两分支，最终分支值逐步断言为 `[1,0]`、`[2,1]`、`[5,4]`。

| 阶段 | React commit | Page 调用 | segment 调用/总路径 | segment 总字节关→开 |
| --- | ---: | ---: | ---: | ---: |
| 单分支 | 1 | 0 | 1/1 | 90→75 |
| 双分支 | 1 | 0 | 2/2 | 180→150 |
| 同事件三次双分支更新 | 1 | 0 | 2/2 | 180→150 |

只有变化的叶级 segment 写入，每个调用 1 路径；Page 与祖先 segment 没有级联写入。不同 Component 实例不能共享一次 `setData`，合并目标是每轮每个变化实例一次，不是全页只允许一次。

`runtime-batching.test.ts` 另测五次**分别完成**的同步 commit（左三次、右两次）：微任务之前零 segment 写入，之后两个叶级各一次、最终值 3/2；segment 事件返回前立即刷新，随后卸载丢弃等待中的写入并删除 registry。它与一个事件内 React 自动批处理不是同一证据。现有 Page 最新快照合并、segment 引用跳过已覆盖该目标。

### CPU 与实际 Web 回归边界

静态岛关闭，n=100，p50/p95 ms；React、serialize、diff 来自 metrics on，端到端来自 metrics off，不互相相减。

| 阶段 | React | serialize | diff | 端到端 |
| --- | ---: | ---: | ---: | ---: |
| 同窗口 500→510 | 0.0430/0.0530 | 0.0070/0.0077 | 0.0048/0.0056 | 0.0682/0.0822 |
| 跨窗口到 3000 | 0.1712/0.2025 | 0.0257/0.0273 | 0.0060/0.0075 | 0.2712/0.3022 |
| 双分支更新 | 0.2546/0.2634 | 0.0410/0.0421 | 0.0445/0.0469 | 0.3697/0.3831 |
| 同事件三次双分支更新 | 0.2543/0.2619 | 0.0409/0.0424 | 0.0446/0.0457 | 0.3695/0.3797 |

这是 Node 热 VM 的探索性 CPU 观测，不是绘制、流畅度或设备提升。静态岛开关的部分 CPU 观测上升，不能从字节减少推导整体加速，也不扩大列表项/事件支持范围。

实际浏览器通过公开 RN 入口编译临时页面 `/tmp/rnw-plan-p1-6-web-XM7vq5`，深层分支直接使用仓库 fixture；列表使用相同参数和渲染结构，但补上有界 flex 父容器。最初未限制内层高度导致列表实际视口 10000 px、100 项全部挂载；修正的只是临时验证页面，实际列表视口为 634 px（667 px 容器扣除两个控件），与 Node 667 px 数据明确分开。等待 onLayout/窗口稳定后，在静态岛关/开两版验证 500→510 节点 ID 不变、3000 只挂载 30–36、回到顶部、插入/删除保留相邻项 ID，以及深层点击和重挂载；均无浏览器异常。初次未等布局稳定的窗口断言不作为回归结果。

截图 `/tmp/rnw-plan-p1-6-web.png`、`/tmp/rnw-plan-p1-6-static-web.png` 已查看。`npm test` 381 项（含静态岛差分）、`npm run typecheck` 通过。微信开发者工具、iOS/Android 真机的滚动帧率、桥接量、补窗计时及 segment 生命周期仍 **未验证**；本阶段未上传或发布。

## 长列表按宿主 ID 传输

微信构建的 `renderOptimization: { keyedChildren: true }` 默认关闭。构建开关开启时，只有显式设置 `keyedChildren` 属性的 `View` 或 `ScrollView` 会参与优化。用于滚动内容的内部 `View` 也接受外层 `ScrollView` 的标记。内容达到 64 个直接宿主子节点时，顺序与子树分开传输；列表缩短时沿用该表示，清空或撤销标记后回到普通数组。文本内部、直接交由 segment 渲染的根数组和 Web 预览沿用原表示。分段内部的 `View` 或 `ScrollView` 可独立标记。

顺序数组只含宿主 ID。行数据按 ID 分入 127 个固定桶，WXML 的同一个 `wx:for` 用原宿主 ID 作为 key，按需取出节点。插入更新顺序和新增项，删除更新顺序并替换涉及的桶，清空桶时写 `null`。这使长期增删无需积累被删记录。大范围插删仍会传输与子节点数成正比的顺序数组。删除的补丁大小取决于桶内数据，某些宿主 ID 分布会提高碰撞率。首屏增加顺序数据和索引，WXML 查表与重新计算的设备成本待测。

```sh
pnpm run build
node --import tsx scripts/benchmark-rendering.ts --mode compare --comparison keyed-children \
  --iterations 100 --warmup 10 --build-samples 5 --build-warmup 2 --instrumentation both \
  > /tmp/rnw-keyed-children-paired.json
```

### 历史 Node VM 配对结果（构建级启用，2026-12-05）

Darwin 27.2.0 arm64，Node 26.14.0，100 对交错样本。这批样本来自收窄启用范围前的旧实现，构建开关开启后会优化所有达到阈值的列表。静态岛和 React Compiler 均关闭。以下字节是 Page `setData` 补丁的 JSON UTF-8 估算，时间来自关闭埋点的 Node VM。原始报告为 `/tmp/rnw-keyed-children-paired-reuse.json`，源码 SHA-256 为 `8b37ad0b5cef3435cbfbfaaa2728a32ecd60fb2a3ff828957850cb137cd06ac4`。

| 千行列表 | Page 字节 关→开 | 路径 关→开 | VM p50 ms 关→开 | VM p95 ms 关→开 |
| --- | ---: | ---: | ---: | ---: |
| 首屏 | 555194→579534 | 1→1 | 16.451→19.042 | 17.773→20.081 |
| 中间插入 | 289581→14662 | 501→2 | 12.801→11.285 | 14.578→12.897 |
| 中间删除 | 555013→18600 | 1→2 | 12.749→11.296 | 14.596→13.496 |
| 相邻交换 | 1157→77 | 2→2 | 10.869→11.010 | 12.209→12.833 |

中间插入和删除分别少传约 94.9% 和 96.6% 的 JSON 字节。每次操作仍为一次 Page 写入。首屏字节增加约 4.4%，首屏 VM p50 增加约 15.7%。开启时可复用内容未变的宿主快照，插入和交换的 diff p50 分别由 0.763、1.223 ms 降到 0.250、0.224 ms；删除由 0.006 ms 增至 0.224 ms。小窗口 `FlatList` 的补丁字节和路径一致。实验构建总字节由 410241 增至 412779。

微信开发者工具基础库 3.18.1 验证了千行场景的中间插入、移除和相邻交换，按原生 selector 查询的行位置核对结果。另用开启静态岛的临时页面验证从 62 增至 64 个直接宿主子节点时，已输入的文本保留且按钮点击只触发一次，清空重挂后恢复初始值。深树中的分段增删均产生 segment 写入，新增行的 `onLayout` 高度从未测量更新为 16.5 px。相同 fixture 的 Web 构建在开关前后四个文件逐字节一致。iOS/Android 真机上的交互延迟、绘制和驻留内存仍待测，因此该功能作为可选实验交付。

### 按列表启用的 Node VM 配对结果（2026-12-05）

同环境、同命令复跑 100 对样本，只有千行 `keyed-list` 场景的列表标记了 `keyedChildren`。带标记的列表在开关关闭时使用普通数组。未标记的 `large-tree` 对照首屏各为 553,604 B／1 路径，更新各为 56 B／1 路径。窗口化 `FlatList` 的首屏、插入和删除补丁也一致。标记列表插入从 289,581 B／501 路径降至 14,662 B／2 路径，删除从 555,013 B／1 路径降至 18,600 B／2 路径，首屏从 555,194 B 增至 579,534 B。原始报告为 `/tmp/rnw-scoped-keyed-paired.json`，源码 SHA-256 为 `ffa671583876b17bced014c66b27af02203139d7e47c776a6ab21fa5d2b26d10`。

生成产物的 Node VM 集成测试在同一页面检查了标记列表与未标记列表的实际数据格式，以及普通和横向 `ScrollView` 的标记位置。微信开发者工具基础库 3.18.1 验证了两张列表的插删、标记列表移动与切换标记后的输入值和计数保留，以及清空后重挂时恢复初始状态。真机性能仍待测。
