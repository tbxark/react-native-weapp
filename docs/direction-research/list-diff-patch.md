# 大列表插入、删除与 `setData` 补丁

## 结论

**保留现有通用 diff。长列表允许窗口化时，先用现有 `FlatList` 建立设备基线。需要全量挂载且频繁插删时，若设备测出 `setData` 更新慢，再试点「稳定 ID 顺序数组 + 行数据表」。** 当前中间插入早已优化成后缀覆盖，仍有 501 个写入路径。中间删除保留整数组替换，其 diff 计算占用很少，代价主要体现在提交的 JSON 体积。若设备慢在 React，优先试点行级 memo 和稳定 props。 [当前 diff](../../packages/runtime/src/runtime/diff.ts#L41-L73) · [历史补丁和计时](../rendering-baseline.md#p1-2列表补丁与类名缓存) · [本次复测](#本次复测2026-12-05)

## 为什么插入、删除和重排成本不同

1. **React → 宿主树。** 基准用稳定数据 key 渲染 1,000 个非窗口化 `View` 行，先在下标 500 插入，再删除该行，再交换 500/501。React reconciler 调用插入、删除等 mutation 接口，宿主 ID 随实例保留。删除或移动会更新事件、布局及 segment 登记。基准校验行顺序、保留行的宿主 ID 与子树。 [fixture](../../scripts/benchmark-rendering-fixture.tsx#L121-L153) · [宿主 ID](../../packages/runtime/src/runtime/renderer.ts#L15-L39) · [插入与删除](../../packages/runtime/src/runtime/renderer.ts#L214-L262) · [reconciler 接线](../../packages/runtime/src/runtime/renderer.ts#L328-L341) · [基准断言](../../scripts/benchmark-rendering.ts#L590-L598)
2. **宿主树 → 快照 → WXML。** `resetAfterCommit` 序列化宿主树。未标记 `dirty` 且深度、owner、文本上下文相同的节点可复用缓存。WXML 遍历 `children`，用 `wx:key="id"` 标识视图条目。补丁仍用数组下标，移动一行时要为受影响下标提供对应的值。 [序列化](../../packages/runtime/src/runtime/renderer.ts#L143-L169) · [提交阶段](../../packages/runtime/src/runtime/renderer.ts#L283-L325) · [WXML 循环](../../packages/cli/src/build/template.ts#L3-L5) · [补丁下标](../../packages/runtime/src/runtime/diff.ts#L48-L67)
3. **快照 → 补丁。** `diffChildren` 跳过相同引用。下标与 ID 均相同的项可做字段级 diff，新项或移动到该下标的项提交完整子树。增长或等长时，若新数组至少 16 项且整项覆盖数严格超过新长度的 75%，改发整个数组，并移除已经生成的该数组下属路径。所有缩短直接替换对应数组，空根 `tree` 首次非空也整发。已挂载的长数组只追加一行且其余项无变化时，补丁仅需写新下标。 [diff](../../packages/runtime/src/runtime/diff.ts#L8-L73) · [阈值与删除回归](../../test/diff.test.ts#L378-L461)
4. **补丁 → Page 或 `rn-segment`。** Page 合并同一轮待提交的快照，对最后一次发送的 `previous` 做 diff，非空才调用 `setData`，回调触发布局测量。16 层通用模板到达深度边界时，支持子树切分的宿主将子节点交给 `rn-segment`。组件已挂载时也走同一个 `diffTree`，首次挂载发送完整 `tree`。把整张长列表移入同一 segment，缩短时仍要替换整个列表数组。Web 共用宿主快照，按 ID 复用 DOM 并独立更新顺序。 [Page 提交](../../packages/runtime/src/runtime/page.ts#L20-L86) · [深度常量](../../packages/host-spec/src/host.ts#L1) · [切分](../../packages/runtime/src/runtime/renderer.ts#L143-L168) · [segment 提交](../../packages/runtime/src/runtime/segments.ts#L215-L289) · [Web DOM 协调](../../packages/web/src/web/web.ts#L248-L274) · [Web 快照消费](../../packages/web/src/web/web.ts#L305-L319)

## 微信数组语义与证据边界

- 微信维护的 Component 类型定义说明 `setData` 接受 JSON 可表示的值和形如 `arr[2].label` 的数据路径。仓库已有一项 DevTools 2.02.2609250、基础库 3.18.1、iOS iPhone 12/13 模拟环境的原生 Page 探针。每次动作在前一次 `setData` 的真实回调中执行，索引写入保留其余项并能在尾部增长数组，写 `probe.length` 得到对象 `{length: 2}`，直接改写 `probe` 则正确缩短。目标真机以及 Component/Skyline 上各项行为仍待复测。 [微信 Component 类型定义](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.component.d.ts) · [仓库模拟器版本，第 3–7 行](../wx-api-verification.md#L3-L7) · [原生数组探针，第 127–146 行](../wx-api-verification.md#array-setdata-paths-2026-12-03)
- 官方类型定义还列出 Component 的 `groupSetData` 与 `replaceDataOnPath`/`applyDataUpdates`。前者组合更新，后者写指定路径，公开类型未提供数组删除操作。开源 glass-easel 的独立接口文档列出 `spliceArrayDataOnPath`，不能据此确认目标微信客户端的 Page/Component 暴露同名能力。`.length`、直接改 `this.data`、依赖未确认的 splice 接口均不适合作兼容路径。 [微信 Component 类型定义](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.component.d.ts) · [glass-easel 高级更新](https://github.com/wechat-miniprogram/glass-easel/blob/master/glass-easel/guide/zh_CN/data_management/advanced_update.md)

## 历史测量与本次复测

历史 P1-1 的中间插入是 555,565 B / 1 路径，P1-2 降为 289,581 B / 501 路径，JSON 估算字节减少约 47.9%。删除仍为 555,013 B / 1 路径，交换两行仍为 1,157 B / 2 路径。前后各为一次 Page 调用，旧/新代码未交错采集。 [历史 P1-1](../rendering-baseline.md#L62-L65) · [P1-2 补丁与耗时](../rendering-baseline.md#L111-L150)

P1-3 样式缓存后的基准中，列表更新的 React p50 已从约 21–23 ms 降到约 7 ms。其后的 React Compiler 关/开配对中，大树顶部标签更新的 React p50 由 7.217 降至 0.042 ms，`keyed-list/insert` 则为 7.087→7.215 ms，补丁不变。把更新状态留在列表外与频繁改变 `items` 是两类工作负载。 [样式缓存](../rendering-baseline.md#L178-L196) · [React Compiler 配对基准](../rendering-baseline.md#L216-L229)

### 本次复测（2026-12-05）

工作区 HEAD `0abc2b3`。使用工作区已有的 `dist/build.js` 和 workspace 构建产物，此次未重建 `dist`。基准在临时目录重新编译 fixture。源码与锁文件哈希会在运行前后核验，脚本未核验旧 `dist` 的构建来源，所以另用直接加载 `src` 的 diff 单测核对关键行为。环境为 Darwin 27.2.0 arm64、Node v26.14.0、React 19.3.0、react-reconciler 0.34.0、rolldown 1.2.19。JSON 报告 `status: ok`，`sourceSha256` 为 `4ea8ce8c86f9c9e11ca141170f51bc04807c0ccd43f3a92581ecc295011dfae8`，`lockSha256` 为 `8c313bcd9ef0df32ac0e31c25f0ec8483d99b14a9f1f4c12741aaf2f875ca3b8`。 [脚本产物入口，第 9–14 行](../../scripts/benchmark-rendering.ts#L9-L14) · [编译和临时目录，第 868–939 行](../../scripts/benchmark-rendering.ts#L868-L939) · [哈希核验与边界，第 992–1025 行](../../scripts/benchmark-rendering.ts#L992-L1025)

```sh
node --import tsx scripts/benchmark-rendering.ts --mode compare --comparison static-islands \
  --iterations 25 --warmup 5 --build-samples 1 --build-warmup 0 --instrumentation both \
  > /tmp/rnw-direction-list-current-0abc2b3.json
node --import tsx --test test/diff.test.ts
```

下表为静态岛、React Compiler 都关闭时的 p50/p95（ms），每个阶段 n=25。CPU 子阶段在 metrics on 采集，端到端在 metrics off 采集。每阶段 Page 一次，segment 零次。所有样本的路径及字节在各自阶段一致。端到端包含模拟补丁克隆与 VM 微任务。JSON 字节由 `Buffer.byteLength(JSON.stringify(patch), 'utf8')` 得到。真机桥接流量、视图布局、绘制和帧耗时尚无测量。 [JSON 字节与补丁模拟](../../scripts/benchmark-rendering.ts#L62-L80) · [聚合指标](../../scripts/benchmark-rendering.ts#L683-L736) · [计时边界](../../scripts/benchmark-rendering.ts#L1017-L1025)

| `keyed-list` 阶段 | Page JSON B | Page 路径 | React | 序列化 | diff | VM 端到端 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 首屏 | 555,194 | 1 | 9.724/11.237 | 1.747/2.906 | 0.002/0.007 | 15.007/16.384 |
| 中间插入 | 289,581 | 501 | 7.392/8.888 | 1.347/3.419 | 0.668/0.970 | 11.220/12.876 |
| 中间删除 | 555,013 | 1 | 7.105/8.488 | 1.346/1.593 | 0.007/0.013 | 11.566/12.574 |
| 相邻交换 | 1,157 | 2 | 7.456/8.139 | 1.333/1.698 | 1.072/2.511 | 9.932/10.890 |

- **直接加载当前源码的单测 12/12 通过。** 另一个更重的 1,000 行合成 fixture 的诊断为 `prior=1649406 bytes, current=833258 bytes, positions=501`，字节数取决于行形状。删除、阈值回退、深层与静态岛补丁、随机序列均检查快照可重建。 [单测入口，第 1–3 行](../../test/diff.test.ts#L1-L3) · [插入，第 304–328 行](../../test/diff.test.ts#L304-L328) · [删除与静态岛，第 443–499 行](../../test/diff.test.ts#L443-L499) · [随机序列，第 618–634 行](../../test/diff.test.ts#L618-L634)
- **本次静态岛对照。** `keyed-list` 开岛后仍是 0 个岛实例，各阶段 JSON 字节与路径均相同。单独的 100 项 `FlatList` fixture 使用固定行高，当前窗口 7 行。数据头部插入或删除均为 5,949→5,242 B（关→开）、1 次 Page 调用、8 个路径。同一窗口内小幅滚动零写入。该数据适用于此 fixture 的窗口和布局参数。 [行数据与尺寸](../../scripts/benchmark-rendering-fixture.tsx#L8-L16) · [窗口 fixture](../../scripts/benchmark-rendering-fixture.tsx#L79-L102) · [静态岛适用范围](../static-islands.md#L1-L5) · [历史窗口对照](../rendering-baseline.md#L273-L289)
- **本次深层 segment 对照。** 单分支更新 Page 零次、segment 一次 90 B，双分支各有一次、合计 180 B（关岛）。这表明现有深度隔离能让深层独立更新留在涉及的实例。被移动或删除的行若都在一个数组内，其结构更新仍由这个数组的所有者承担。 [历史 segment 对照与同轮提交回归，第 291–303 行](../rendering-baseline.md#L291-L303) · [segment 发表，第 215–255 行](../../packages/runtime/src/runtime/segments.ts#L215-L255)

## 候选与取舍

| 路线 | 算法与可能收益 | 还原性、扩展性、微信兼容性 |
| --- | --- | --- |
| 现有后缀路径 + 整数组回退 | 引用跳过与下标扫描，中间增长仍发送受影响的行子树。若确认设备延迟对路径数量敏感，可用相同样本比较现有阈值与整数组，覆盖不同大小的行和深路径。 | 当前通用宿主、静态岛和 segment 均走同一路径。删除约束来自微信数组语义。用 `JSON.stringify` 给两种补丁计价会增加逻辑层工作，需一起测。 [diff](../../packages/runtime/src/runtime/diff.ts#L8-L73) |
| 窗口化 + 稳定行组件 | 首先在现有 `FlatList`/`VirtualizedList` 调整窗口与批量参数，有准确尺寸时提供 `getItemLayout`。可另试 `memo(Row)`、稳定样式/回调及将不相关状态收窄，针对 React 更新成本。 | `VirtualizedList` 仍建立全量 `rows` 元数据，逐次生成 `row` 对象。窗口外行会退出宿主树，业务若要求保留未显示行的实例或输入状态，需要验证或显式管理。UI 依赖 `index` 时，移动行后须更新相关 props。 [现有 memo](../../packages/components/src/components/lists.ts#L72-L82) · [窗口中的行](../../packages/components/src/components/lists.ts#L403-L447) · [行元数据](../../packages/components/src/components/lists.ts#L452-L516) |
| 稳定 ID 顺序数组 + 行数据表 | 在明确的列表边界内，WXML 按 ID 查出行数据。插删时替换轻量 `order`，只提交新增或变更行。删除可先将独立行字段置 `null` 再回收。顺序数组一旦整发仍为 `O(n)` 个标量，但无需重发行子树。 | 建议在 Page/segment 传输层引入该表示。待验证 WXML 查表是否导致整表重算、`wx:key` 能否保留输入和滚动状态，以及删除回收和跨所有者移动的行为。行表另存一份有序 ID，首屏字节与驻留内存应纳入对照。 [现有模板绑定](../../packages/cli/src/build/template.ts#L3-L5) · [Web DOM 协调](../../packages/web/src/web/web.ts#L248-L274) · [微信 WXML 列表](https://developers.weixin.qq.com/miniprogram/dev/reference/wxml/list.html) · [glass-easel 模板文档](https://github.com/wechat-miniprogram/glass-easel/blob/master/glass-easel/guide/zh_CN/basic/template.md) |
| 分块/独立 segment | 将数据分在有稳定 ID 的块，插删通常只替换变动块和少量边界。可先试同一数据所有者的分块协议，确认确实需要隔离再新增 Component 实例。 | 若每次按下标重新分组，头部插入可能改写后续所有块。行跨块需要验证输入、焦点、动画与滚动锚点。新增 Component 会引入生命周期、布局范围、不同实例更新不同步等成本。 [切分，第 143–169 行](../../packages/runtime/src/runtime/renderer.ts#L143-L169) · [segment 发布及生命周期，第 215–289 行](../../packages/runtime/src/runtime/segments.ts#L215-L289) · [静态岛跨边界约束，第 185–203 行](../rendering-optimization-spec.md#L185-L203) |

稳定 ID 路线的字节规模可以单独估算。设 1,000 个六位数 ID，模拟新增行有 526 个 ASCII 字符负载，整发 `order` 加一条新增行路径为 7,599 B，整发缩短后的 `order` 加 `null` 为 7,047 B。以下仅计算两种 JSON 对象的字节，未实现或验证 WXML 查表、清理或模板更新。其收益最依赖大行和频繁结构编辑，不能用这两个值替代对真实列表的对照。

```js
const order = Array.from({ length: 1000 }, (_, i) => 100001 + 3 * i);
const inserted = [...order.slice(0, 500), 103001, ...order.slice(500)];
const bytes = (ids, row) =>
  Buffer.byteLength(JSON.stringify({ 'tree[0].order': ids, 'tree[0].rows.r103001': row }), 'utf8');
console.log(bytes(inserted, { id: 103001, body: 'x'.repeat(526) }), bytes(order, null));
```

## 实施前的选择条件与实验

测列表数据协议时固定渲染引擎。若同一列表仍卡在滚动或可见帧，可以复用原场景进入单页渲染对照。 [Skyline 渲染实验](skyline.md#对照实验与决策门槛)

1. **先定位实际瓶颈。** 同一业务列表用当前表示，固定 UI、数据、renderer、组件框架、设备、微信/基础库版本、刷新率和埋点设置。旧版与候选同设备交错测试，探索 20 对，依赖 p95 作决定时至少 100 对。用 metrics on 看 React、序列化、diff、Page/segment 次数、路径和 JSON B。通过实际回调或平台更新统计定位视图更新时间，metrics off 用真机工具测从交互到可见更新、掉帧及滚动帧时。回调是更新结束的代理信号，视觉和帧要单独验证。 [项目既有采样原则](../static-islands.md#性能记录与正确性分开) · [微信更新性能统计](https://developers.weixin.qq.com/miniprogram/dev/framework/update-perf-stat.html) · [微信 Component 类型定义](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.component.d.ts)
2. **优先比较可回退的候选。** A 为原实现，B 为 `FlatList` 窗口或 memo 行（单独切换），C 为受控全挂载列表的 ID 表。用 100/1,000 行、小行/复杂行、头/中/尾插删、相邻/跨距重排、移动与内容更新同次发生，另测 0↔非空及快速连续更新。按设备分别记录首屏、更新和内存。在必要时单独测试静态岛开关与 Skyline，避免把多项变化混到一次对照。C 如涉及跨多 Component，额外验证挂载、卸载、回调延迟和过期提交，不依赖 Page 与多个实例调用具有原子性。 [现有短路与发布流程](../../packages/runtime/src/runtime/page.ts#L25-L87) · [模板切换与跨实例限制](../rendering-optimization-spec.md#L185-L194)
3. **建议原型门槛，待目标设备与业务确认。** C 只在全挂载为业务要求且设备数据指向提交后更新成本时做。用 1,000 行头/中插删验证 JSON B 至少减少 80%，单列表单次编辑先以一次 Page 或 Component 更新为目标。设备端 p95 交互到可见更新至少改善 15%，首屏与正常滚动 p95 各自恶化不超过 5%。在 iOS/Android 目标设备和支持矩阵中的最低基础库上验证精确顺序、稳定 ID、点击/事件对象、焦点和光标、滚动锚点、`ref` 与 `onLayout`、静态岛回退和 Web 行为。未达到门槛时保留通用数组方案，窗口或 memo 按业务列表独立试点。
4. **限制首版适用范围及回滚。** 若落实 C，建议默认关闭且仅显式标记的单一列表边界启用。以宿主数字 ID 派生 `r42` 这类路径键，避免业务 key 中的点号或方括号被解释成数据路径。在同一实例同一次 `setData` 中更新顺序和行，使用不重叠的路径。为已删除行的残留字段设置回收上限，评估全表压缩和持续插删后的内存。关闭试验时从下一次挂载使用通用数组的全量初始化。 [现有父子路径处理](../../packages/runtime/src/runtime/diff.ts#L48-L65) · [快照与表示切换规则](../rendering-optimization-spec.md#L185-L194)
