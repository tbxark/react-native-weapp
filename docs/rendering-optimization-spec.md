# 微信渲染优化与半编译 Spec

- 状态：M0/M1 实验实现；M2 真机验收未完成，静态岛默认关闭
- 日期：2026-12-02
- 范围：微信小程序构建、React 渲染及其验证；Web 预览保持兼容

## 1. 背景与目标

当前项目允许 RN/Expo 页面继续使用 React 组件和 Hooks，构建微信小程序工程。运行时 React reconciler 维护宿主节点树，序列化树并通过 `setData` 驱动预先生成的通用 WXML 模板。模板本身是静态文件，页面的节点结构和数据由运行时决定。

该方案的优点是可以支持动态组件、条件、列表和 React 生态；代价是通用模板要描述不同宿主类型和层级，渲染数据还包含节点类型、结构、属性和样式。实际瓶颈及各部分占比尚未量化，不能预设 `setData`、样式、React 或微信渲染层一定是主要瓶颈。

本提案借鉴 Taro 的半编译思路，在保留现有运行时作为正确性基线的前提下，研究并实现可回退的局部 WXML 专用模板。第一阶段保留完整 React 树，不进行业务表达式或 React 节点剪枝；优先减少满足严格条件的宿主子树在微信侧的通用模板拼接和结构数据。

### 1.1 目标

1. 建立可复现的基线，分别度量 JS、数据传输、微信渲染和包体积。
2. 对可证明结构稳定的局部宿主子树生成专用 WXML；数据、样式仍来自原有 React 执行结果。
3. 不改变用户代码的 React 可观察行为；不满足条件时回退到当前通用模板。
4. 支持重复实例、页面和既有 `rn-segment`；保留 Web 预览。
5. 用自动化差异测试和微信开发者工具、iOS/Android 真机验证正确性及收益。

### 1.2 非目标

- 不要求所有 RN/Expo 应用都能静态编译，也不声称完整 RN 或原生模块已经兼容。
- 第一阶段不删除 React Fiber 或宿主节点，不静态执行用户组件，不把 Hooks、Context 或 JS 逻辑迁移到 WXML。
- 不在第一阶段编译 `Pressable`、`TextInput`、`ScrollView`、自定义组件内部、条件或循环；它们继续使用运行时。
- 不替换 React reconciler，不引入 Taro 的 DOM/BOM 实现，不改动路由或现有 RN/Expo API 的语义。
- 不承诺仅凭模板优化就缩短首屏、降低内存或达到某个性能倍数；必须实测。
- Skyline、原生 DOM、全页面静态编译、跨端 Vue 支持不属于本提案。

## 2. 调研结论与现状

### 2.1 Taro 参考

Taro 的默认小程序渲染路径由运行时生成节点数据，再通过通用模板和 `setData` 渲染。其 [CompileMode RFC](https://github.com/NervJS/taro/discussions/14708) 提出：对标注的 JSX 局部生成专用模板，在能够安全识别时提取静态部分；无法处理的内容回到通用模板。其[半编译文档](https://docs.taro.zone/docs/complier-mode)指出功能从 v3.6.23 起提供，并说明框架支持范围；Taro 4 发布介绍也将它列为性能优化方向。

本地检视的 Taro 源码声明版本 4.3.3，提交为 `912511918be92fbf656c375acd111070ef49817c`，不是发布标签的验证。该版本的 Webpack 路径要求 `experimental.compileMode === true` 并在 JSX 上标记 `compileMode`；SWC 快照显示静态文本被放入模板，同时动态文本和样式保留运行时绑定。源码有对特定自定义组件的局部回退，但不能据此保证所有不支持语法、所有打包器都安全回退。其运行时将节点修改作为路径更新入队并批处理，也支持向 CustomWrapper 分发更新，不能描述为每次都发送整棵树。以上是源码阅读结果，不是真机性能验证。

RFC 中的性能论证主要针对通用模板的 `<template>`、`wx:if`、`wx:for` 带来的渲染层节点开销，而不只是 `setData` 字节。不同程序、基础库和设备的收益需独立测量。RFC 描述的是设计，不应把所有设计例子当作特定 Taro 版本已经完整实现；社区个别反馈也不能证明“出现任何 JS 变量就必然整体回退”。

本项目采用更保守的第一步：**静态化宿主结构，不先剪枝 React 树或静态执行用户代码**。后续是否剪枝、优化事件或处理循环，应由单独设计和正确性测试证明。

### 2.2 本项目基线

- [`packages/cli/src/build.ts`](../packages/cli/src/build.ts)：为配置的页面生成入口、WXML/JSON 和共享模板，以 rolldown 构建微信 CJS；另有 Web 构建。`react-native` 指向本库兼容层，Expo 等依赖按 shim、alias/exclude 策略解析。
- [`packages/components/src/components/primitives.ts`](../packages/components/src/components/primitives.ts)、[`packages/components/src/components/styles.ts`](../packages/components/src/components/styles.ts)：RN 组件是 JS 实现；例如 `View` 和 `Text` 要处理默认样式、属性与事件，不能仅把 JSX 标签机械地替换成 WXML。样式要经过合并和转换。
- [`packages/runtime/src/runtime/renderer.ts`](../packages/runtime/src/runtime/renderer.ts)：自定义 `react-reconciler` 宿主维护节点和事件映射；commit 后序列化节点树。
- [`packages/host-spec/src/host.ts`](../packages/host-spec/src/host.ts)、[`packages/cli/src/build/template.ts`](../packages/cli/src/build/template.ts)：静态 WXML 模板按宿主类型分支，允许的原生属性和事件来自固定清单。页面和 segment 共享模板。
- [`packages/runtime/src/runtime/page.ts`](../packages/runtime/src/runtime/page.ts)、[`packages/runtime/src/runtime/diff.ts`](../packages/runtime/src/runtime/diff.ts)、[`packages/runtime/src/runtime/segments.ts`](../packages/runtime/src/runtime/segments.ts)：页面提交增量补丁；同一轮提交合并；深层节点按模板深度切分为有独立 `setData` 的 segment。`Text` 在深度边界有特殊处理。
- [`packages/components/src/components/lists.ts`](../packages/components/src/components/lists.ts)：列表已有窗口化；优化应测可见窗口及滚动更新，不应假设整个数据集同时渲染。
- [`packages/web/src/web/web.ts`](../packages/web/src/web/web.ts)：Web 使用同一 reconciler 生成宿主树，再由独立 DOM 适配层渲染；不能因微信专用转换破坏 Web。
- [`docs/wx-api-verification.md`](wx-api-verification.md)：已记录开发者工具 iOS 模拟器上的行为，包括 segment 包装、布局与长按限制；并非 Android 或真机验证。
- 本地研究目录的 `docs/expo-weapp-research/docs/performance-benchmark.md` 有原型基准和采集方法，但其 Reconciler 是旧的全树写入原型，Taro 对照和微信耗时尚未完成，不能将其中数字当成当前实现的性能数据；研究仓库与产物可能不随本项目发布。

2026-12-03 在提交 `57cac5a`、Node v26.14.0 上重新执行 `npm test`：339/339 通过，`npm run typecheck` 通过；原生 tabBar 已挂载页面参数更新用例已通过，此前的失败不是当前基线问题。segment 的 `detached` 会清空登记的 instance/attachment，迟到 `setData` 回调的有效性检查会先按实例身份短路，不再读取已卸载实例的 `properties`。新增 `test/runtime-batching.test.ts` 回归用例在 fake `wx` 下模拟 attach/update → detach → 丢弃 properties → 迟到回调及页面关闭，确认不会读取 properties、发起查询或抛出异常；此前的 segment `TypeError` 在当前实现已不复现。

随后在独立临时目录重新构建 `57cac5a` 与 P0 完成提交 `d5f2d82` 的 dashboard、components、showcase 小程序和 showcase Web；四组分别为 13、14、21、4 个文件，文件树及逐文件 SHA-256 全部一致。两组使用同一 Node 26.14.0 和已安装依赖，产物仅保留在本地 `/tmp/rnw-p0-acceptance-lNnp3f`，不是设备验证。

同环境下的轻量探针观察到：`jsx`、`createElement` 和 `cloneElement` 创建的元素，其 props 身份在组件接收时保留；host 的 `createInstance` 也收到相同 props 对象。`cloneElement` 会产生不同的 props 对象。这只是当前 React/renderer 路径的局部观察，不能推广为 React 的公开保证。

### 2.3 对此前讨论的修正

- “静态样式提取零语义风险”“样式通常占首屏最大部分”均未经证明：RN 样式数组、覆盖顺序、默认值、单位、CSS 优先级和动态值都可能改变结果，收益也必须测量。
- 当前 `cls` 主要承载布局测量及 pointer-events 相关 class，不能直接当作已实现的通用业务样式 class 机制。
- 不能由一条社区反馈推断 Taro 半编译遇到任意变量都会整棵退化，也不能假设所有不支持语法在所有版本都已正确自动降级。
- 专用模板可以减少通用模板层级和结构传输，但第一阶段保留 React 树，因此不保证减少 React 节点数或 JS reconciliation 工作。

## 3. 设计原则

1. **正确性优先**：以同一版本现有微信运行时的可观察行为为对照，而非承诺超出现有实现的 RN 能力。
2. **两道证明**：构建期只接受明确受支持的语法和绑定；运行期还要验证实际宿主结构，不符合即回退。
3. **不重复执行**：回退只切换序列化/模板表示，不重新调用业务组件、不额外执行表达式或重挂载 React 树。
4. **边界显式**：第一阶段优化可识别的闭合子树；无法判定的组件及其子树留给通用路径，不猜测用户组件是否纯粹。
5. **收益可测**：优化命中率、setData 大小/次数、包体积与性能分别报告；任何收益结论都标明设备和测试方式。
6. **平台隔离**：微信构建可以进行专用 transform；Web 保留原语义，不能把微信专用属性泄漏给浏览器 DOM。

## 4. 方案总览

```text
用户 TSX/JSX
  ├─ 微信构建：绑定分析 → 符合条件的 JSX 子树生成 shape 描述与私有元数据登记
  │              → 原有 JS/TSX 构建及模块解析
  │              → 生成通用模板 + 专用 WXML 模板
  └─ Web 构建：原有路径，不插入微信专用标记

微信运行时
  React 正常执行原组件、创建和更新完整宿主树
    → 带 shape 标记的宿主根进行结构匹配
    → 匹配：序列化 shape id 和必要的数据槽 → 专用静态 WXML
    → 不匹配：原通用节点树和模板
    → 页面 / segment 的 diff 与 setData
```

这里的“静态”指 **宿主标签及其相对结构在构建期确定**，不是页面数据固定，也不是不用 `setData`。专用模板和通用模板要能在同一个页面、同一个 segment 中混用。

### 4.1 方案取舍

| 方案 | 优点 | 局限 | 决策 |
| --- | --- | --- | --- |
| 维持通用模板并优化 diff | 语义风险相对可控，适用所有现有节点 | 不直接消除通用模板的渲染层开销 | 保留为基线和独立优化方向 |
| 静态样式提取到 WXSS | 可能减少重复的样式数据 | 覆盖顺序、默认值和 CSS 优先级复杂，实际收益未知 | 先度量，另行设计 |
| 静态宿主岛 + 运行时回退 | 专门优化结构，保留 React 生态和动态路径 | 编译/校验成本、模板体积，首版覆盖有限 | 实验性采用 |
| 直接切换 Taro 或全页静态编译 | 可复用已有生态，或进一步减少动态路径 | 引入不同运行模型或限制 React 语义；需重新评估 RN 兼容 | 本提案不采用 |

### 4.2 概念示例

输入：

```tsx
import { View, Text } from 'react-native';

function Greeting({ name }) {
  return <View style={styles.card}><Text>{name}</Text></View>;
}
```

可生成类似以下的专用结构（示意，省略必要的 id/class 和完整绑定）：

```xml
<template name="shape_x">
  <view style="{{node.slots[0].style}}">
    <text style="{{node.slots[1].style}}">{{node.slots[2].text}}</text>
  </view>
</template>
```

`name` 和样式仍由原 React 代码计算；如实际子节点不符合预期，例如表达式产生了空节点、数组或其他组件，则当次提交直接采用通用模板。不为了回退再次执行 `Greeting`。生成的正式模板必须保留受支持节点的完整可观察属性；上例不代表最终文件格式。

## 5. 第一阶段技术规格

### 5.1 开关和兼容性

- 初始实验通过微信构建配置显式开启，例如 `renderOptimization: { staticIslands: true }`；默认关闭。配置最终命名在实现时应同步类型、CLI 校验和文档。
- 关闭时使用现有路径；同版本同输入的行为须与原实现一致。
- 开启只允许改善已支持的行为，不改变 RN API、页面路由或对不支持的模块的现有报错/降级规则。
- 编译无法证明安全的片段时保留原代码和通用渲染；源代码本身有语法或模块解析错误时，仍应按原构建流程报错，不能把真实错误全部吞掉。
- 构建报告以汇总计数和可选的项目相对路径解释命中、拒绝和原因；默认不输出状态值、用户数据、源码内容或机器绝对路径。

### 5.2 编译期分析

在微信 bundle 的 JSX/TSX 被降为普通 JS 之前运行带语义作用域的 AST transform。解析器必须覆盖当前构建可接受的 JSX/TSX 语法，保留源码映射和表达式求值顺序；新增编译依赖的体积和维护成本需评估。具体插件/解析器选择以可运行的最小原型验证为准，不能假定 rolldown 已提供所有需要的 AST API。

首个可执行子集：

1. 仅识别来自 `react-native` 的直接具名导入 `View`、`Text`，允许重命名，必须通过词法绑定证明不是被遮蔽的同名变量，并验证该导入最终解析到本库兼容层；例如被 `exclude` 替换为桩时不可优化。其他来源、命名空间访问和再导出不推断。
2. 岛根为 `View`；内部只允许直接的 `View` 和叶子 `Text`，至少两个宿主元素。`Text` 的内容仅允许编译器能表示为单一文本槽的字面量或表达式。
3. 第一阶段仅允许无事件、无 `ref`、无 `key`、无 spread、无 `onLayout`、无 `pointerEvents`、无其他属性的节点；允许 `style`，它照原组件路径在运行时求值和转换。静态文本也可先作为数据槽，不要求剪枝。
4. 岛内不接受动态组件、子组件、`children` 展开、fragment、条件、循环、嵌套文本或不受支持的属性。岛外保持原 React 语法；可在列表中多次实例化同一可证明的岛，前提是每个实例单独校验。
5. JSX 属性和子节点表达式须按原顺序恰好执行一次。禁止通过新增 JSX prop 传递 shape：业务代码可能读取 `element.props` 或克隆元素，额外 prop 可被观察到。候选机制是在微信 transform 中用私有 helper 接收 JSX 表达式的结果和 shape 描述，登记后返回 **同一个 React element**，不添加 React 节点、不改 element/props、key 或 ref；helper 的绑定名必须避免与用户代码冲突。无法保证上述条件时跳过。
   - 候选 helper 用私有 `WeakMap` 以 element 的 props 对象登记 shape；本库 `View` 读到同一 props 对象时，再以另一私有映射登记其生成的 host element 的 props；renderer 收到原 host props 时取得 shape。映射不暴露给业务代码，不延长 props 生命周期，也不修改 host element 的可见 props。
   - 此机制依赖 props 身份保留，但 React 并不对该身份作公开保证。任何一步丢失身份、出现冲突或无法验证时必须回退通用路径；克隆元素产生新 props 时不能盲目继承 shape。原型必须验证组件及 host 的 props 身份、`cloneElement`、复用元素、多页面和 React 开发/生产模式。若不能做到不改变 React 可观察行为，则放弃此机制，重新设计，不得以隐藏 prop 代替。
6. 编译器生成版本化 shape IR，描述宿主类型、相对父子关系、槽位和生成模板所需绑定，不把动态业务值或用户表达式复制进 WXML。根据规范化 IR 内容生成确定性 ID，检测 hash 碰撞；同构且绑定契约一致的模板可复用。优先选择不重叠的最大候选；父候选不满足条件时，允许其内部独立合格的候选继续分析。
7. 对于未命中的 JSX，保持源码语义；开发模式可报告原因。默认仅处理本次页面依赖图中、解析后的实际路径位于配置项目根目录内的业务模块，排除 `node_modules`、构建输出与生成入口；项目根外文件先不优化。第三方依赖支持及可配置范围留待后续设计。

本地安装的 rolldown 类型定义提供 `transform` hook，且 JS/TS 内置转换在插件 transform 之后；但插件能否在当前完整构建顺序中覆盖所有目标文件、获得足够的绑定信息，仍须原型验证。`writeProject` 目前在打包前写出共享模板；实现时必须在 transform 收集完 shape 后再生成与当前 bundle 一致的模板，不能留下上次构建的 shape。

第一版的发布链：每个被转换模块的 JS 内包含其候选的版本化 IR 描述，并把描述交给私有登记 helper；同一 transform 同时向本次构建独有的收集器提交相同 IR。所有入口完成打包后，按确定性 ID 排序、检查冲突并生成共享 WXML。页面和 segment 共用该次结果，运行时以描述符查匹配，不依赖在收集结束前加载全局虚拟注册模块。整个微信输出继续利用现有 staging/替换流程发布；构建失败不应安装缺少对应模板的新 bundle。重复构建、多入口、并发构建和 tree-shaking 导致的未使用模板须测试并报告。

该子集刻意保守：`Text` 的复杂 children、条件表达式及自定义组件可以在未来扩展，但必须先证明生成结构、更新和事件的等价性。

IR 与数据契约的逻辑示例：

```js
// shape IR；真实 ID 由版本和规范化描述生成
{ version: 1, id: 'shape_x', nodes: [
  { path: [], type: 'view', slot: 0 },
  { path: [0], type: 'text', slot: 1 },
  { path: [0, 0], type: '#text', slot: 2 },
] }

// 一次实际宿主树序列化得到的页面数据
{ id: 42, type: 'view', hidden: false, shape: 'shape_x', slots: [
  { id: 42, testID: '', cls: '', style: 'display:flex;width:180px' },
  { id: 43, testID: '', cls: '', style: 'color:red' },
  { id: 44, text: 'Ada' },
] }
```

此处 `id` 是现有运行时节点身份，不是编译期确定的页面路径；不同实例必须使用各自的运行时 ID。`slots` 的 schema 由 shape 版本定义，覆盖模板实际需要的所有字段；示例不规定最终字段名或省略规则。若某个属性不能由该 schema 原样表达，就不能命中该 shape。

### 5.3 运行期 shape 校验与序列化

- React reconciler 仍创建原有完整宿主节点树；私有映射只为候选根传播 IR，renderer 在内部宿主节点上保存描述符。业务可见的 React element 和 props 不增加标记；`createInstance` 和 `commitUpdate` 都要处理登记存在、丢失或变化的情况。描述符、shape ID 和生成的模板版本必须匹配。
- 每次需要序列化时，校验实际宿主节点类型、数量、顺序及边界与 IR 一致；检查未出现不支持的属性、事件、隐藏状态及跨 segment 的情形。为避免改变 `<text>` 内部行为，第一阶段还须在任意 `text` 宿主祖先下回退。校验可利用现有 dirty/cache 优化，但不能因为缓存遗漏结构变化；shape 标记、相对深度或 owner 改变必须重新校验并使相关缓存失效。
- 即使优化数据不包含通用 children 结构，也必须维护完整的事件表、布局登记、owner、dirty 标志及 segment 登记；不能因为跳过通用序列化的遍历而漏掉副作用。卸载和重新挂载必须清理和更新同样的映射。
- 对文本槽，必须同时检查 host `text` 节点的原始 `props.children` 为非空字符串或数字，且实际产生符合 IR 的单个文本宿主节点；仅检查宿主形状不够，因为单元素数组或返回文本的组件也可能生成同样形状。`null`、布尔值、空字符串、数组、对象和额外节点均回退，不自行改变 React 文本语义或再次调用用户代码。
- 槽值从原宿主节点的序列化结果取得，包含此子集所需的 `style`、`cls`、`testID`、文本等；不得再次计算用户表达式或绕过 `toMiniStyle`。必要的布局 class 与微信默认样式仍生效。
- 形状匹配成功时，页面数据中用 shape ID 与槽替代该岛的通用结构描述；不支持的字段不能悄悄丢失。多实例之间独立携带数据和节点身份。
- 匹配失败时仅对该岛采用原通用序列化；后续提交可以在再次匹配时恢复专用模板，不得更换或重建 React 组件实例。
- 切换 WXML 模板可能重建微信渲染层节点，即使 React 组件没有重挂载。因此不能仅凭 React 状态一致声称完全等价：必须验证正在进行的触摸、祖先事件、滚动与布局。若不能证明切换安全，收窄该候选或让它整个实例生命周期始终走通用路径；验证未完成前不得默认开启。
- diff 规则必须覆盖 shape ID 和槽位变化，而不能只复用当前通用节点字段清单。同 shape 且槽身份不变时可更新具体槽字段；shape 改变、通用 ↔ 专用切换或槽身份/数量改变时，替换对应整棵数据节点，避免旧字段残留。单次 `setData` 的 patch 不应同时包含互相覆盖的父路径和子路径。
- 页面 diff 和 segment 发布依赖引用相等；提交过的序列化结果必须是不可变快照。槽值变化时复制变更路径及所有祖先，不得原地改旧 `slots` 或复用错误的通用/专用缓存；未变化的子树才可共享引用。测试须将实际 patch 顺序应用到前一快照，验证得到下一快照。
- 上述替换保证同一页面或同一 segment 的单个表示切换完整；页面和多个 segment 的 `setData` 是独立调用，不假设它们具有跨调用原子性。保留当前发布顺序，并在异步回调和卸载场景验证最终一致性。
- 内部校验异常应可诊断；遇到可安全回退的不匹配时回退。不能把无法安全恢复的内部不变量破坏伪装成成功或静默丢数据。

### 5.4 WXML 与分段

- 基于同一套 `host.js` 宿主契约生成通用及专用 WXML，避免属性、事件或默认样式出现第二份不一致定义。当前通用 `view`/`text` 模板即使没有业务事件也统一绑定 tap/touch 事件并设置 `data-node-id`；专用模板第一阶段须保留同样绑定和对应节点的运行时 ID，不能把“无业务 handler”当作可随意删除绑定的证明。长按不得改为微信原生 `bindlongpress`。
- 通用模板增加对 shape 的选择入口，shape 分支必须先于通用 `view` 分支；专用模板输出固定的 `view`/`text` 嵌套和必要数据绑定。模板命名、数据格式版本和引用方式必须与运行时代码一致。
- 验证 WXML 模板 import 的实际作用域；初版优先把专用模板与通用模板放在同一生成文件中，页面和 segment 使用同一可见模板集合，不依赖未经验证的传递导入。
- 只在整座岛不跨当前 `templateDepth` 切分边界时使用专用模板。具体判定：令 `d` 为岛根在当前 page/segment 内从 0 开始的宿主深度，`h` 为根到最深后代的边数，包含 `#text` 节点；仅当 `d + h < templateDepth` 时可命中。segment 内深度重新从 0 计算。边界的非文本节点把子树交给新 segment；边界 `Text` 合并后代为负 ID 文本节点，这两种情况都必须回退并保持原行为。
- 不为岛额外插入 `view` 包装节点，不改变 flex、尺寸、pointer-events 或选择器结果；segment 使用现有无页面根包装的规则。
- 空白、特殊字符、插值符号和样式值不能被解释成新 WXML 代码；业务值始终经数据绑定传递，而不是字符串拼到模板中。

### 5.5 样式与事件的后续扩展

**样式提取不是第一阶段前提。** 后续如指标显示其值得投入，可单独设计静态样式到 WXSS class 的优化。至少要证明：RN 样式数组与 `StyleSheet.flatten` 顺序、默认样式和动态覆盖、`undefined`/删除、单位 `px/rpx`、变换、阴影、class 特异性、文本继承和指针事件与原路径一致；对不能证明等价的样式保留内联处理。须同时衡量 CSS/JS 包体积及重复样式场景。

`Pressable`、长按、嵌套事件、`onLayout`、ref、输入和滚动均暂走通用路径。未来引入时，必须明确数据节点 ID、页面/segment 事件归属、冒泡去重、JS 长按定时器、查询 class、异步事件与卸载等契约，并先通过差异测试和真机验证。不能简单按 RN JSX 名称直接生成原生事件绑定。

Taro 的 `CustomWrapper` 也值得用于对照研究：可以另做“把高频更新子树放入独立 segment”的实验，比较不切分、按列表窗口切分和按条目切分的端到端效果；这不是现有 `rn-segment` 已经具备的性能边界功能。新增边界会改变 owner、选择器查询范围、跨组件坐标和 `setData` 次数，也可能增加组件创建与内存开销。必须单独证明事件、`onLayout`、页面/segment 生命周期和真实触摸不回归，不能直接因为深度已有切分机制就认为任意切分安全或更快。

其他可单独立项的方向包括：按目标基础库和组件框架验证微信的新数据更新/批处理 API，并以现有 `setData` 作为兼容回退；针对经测量确为热点的 JS 动画研究 CSS 或其他平台能力；针对后台页面高频更新研究生命周期感知调度。它们均不得假定所有实例支持相同 API，也不得静默丢弃状态或改变回调、动画和恢复显示语义；优先在真机上按相同场景对照，而不是直接与 M1 打包发布。

### 5.6 预计修改边界

- `packages/cli/src/build.ts`：微信 transform 接入、配置验证、shape 收集与模板生成；Web 构建不启用该 transform。
- `packages/components/src/components/primitives.ts`：仅在被证明的内置 `View` 上读取私有 WeakMap，将 IR 登记到其生成的 host element 对应的私有映射；不修改可见 props 或微信原生属性。
- `packages/runtime/src/runtime/renderer.ts`：从私有映射读取 shape、实例校验、槽序列化、缓存失效及完整运行时映射维护。
- `packages/cli/src/build/template.ts` / `packages/host-spec/src/host.ts`：生成 shape 模板与通用模板选择入口，沿用宿主属性及事件契约。
- `packages/runtime/src/runtime/diff.ts`：支持 shape 槽位差异、表示切换和整节点替换；`packages/runtime/src/runtime/page.ts`、`packages/runtime/src/runtime/segments.ts` 保持原有合并及所有权协议，必要时添加基准插桩。
- `types/index.d.ts` 和配置文档：同步实验配置；新增构建、序列化、事件与回退测试，以及基准工具。

这些是拟议职责，不表示现有文件已经提供相应接口。可以按原型结果调整模块拆分，但不得跨越上述语义边界。

## 6. 性能度量与实验设计

### 6.1 指标

针对同一源码、同一构建配置，比较 `staticIslands` 关闭/开启：

| 类别 | 指标与口径 |
| --- | --- |
| 构建 | 构建耗时；JS/WXML/WXSS 文件及总包字节；模板数量、去重数量、命中和回退原因 |
| React/JS | 可重复的 commit 次数；序列化、校验和 diff 耗时；节点数；可获取时的 JS 内存。不要把计时包装开销算成优化收益 |
| 数据桥 | 分页面和 segment 的 `setData` 调用次数、每次及累计 payload 字节，首屏与更新分开。Node 侧以 `JSON.stringify(patch)` 的 UTF-8 长度作为估算，非微信底层实际传输字节 |
| 微信运行时 | 页面首屏可见时间、交互更新延迟及滚动表现；记录采集方法、样本数、p50/p95、硬件、系统、微信和基础库版本 |
| 稳定性 | JS 错误、渲染缺失、事件/布局差异；记录 template 编译和加载错误 |

`setData` 回调时间不能直接等同于屏幕绘制完成；fake `Page` 测试可以核对 payload，不能证明真实微信渲染速度。埋点仅开发/基准启用，不采集内容、不默认上传；基准分别统计有无埋点的影响。

### 6.2 场景

1. **静态结构 + 动态文本**：验证代表性岛和不命中回退，分别记录初始及文本更新。
2. **动态样式**：不同 style 数组、主题和单位，多次更新与恢复；检查样式一致。
3. **列表**：使用已有窗口化列表，比较固定和变化的可见项、滚动、复用、插入/删除；报告实际渲染数量和窗口设置。
4. **混合组件**：岛与 Pressable、自定义组件、条件和多页面同时存在，验证局部命中不影响其他内容。
5. **深层树**：在分段边界前、边界上、边界后分别测试，比较 segment 次数和数据。
6. **代表性真实应用**：Dashboard、Showcase 以及条件允许时的真实 Expo 页面；使用不含用户隐私的固定数据。

每次报告写明冷/热启动定义、预热次数、样本数和聚合方式。探索阶段建议至少 20 次重复；以 p95 作为发布决策门槛时，至少采集 100 组同设备配对样本，交错运行两组并分别报告 p50/p95 和分布，不能用少数极端样本作结论。若设备资源不足，标为探索性结果，不能据此宣称真机通过。iOS 和 Android 分开记录，保证对照组使用同一设备与运行环境。

## 7. 正确性与回退测试

### 7.1 编译与构建

- 直接导入、别名、变量遮蔽、局部同名 `View`、最终被 exclude 的导入、不支持的包导入、spread/ref/key、缺失或不合法输入；验证命中与拒绝原因。
- JS/JSX/TS/TSX、源码映射、表达式只执行一次且顺序一致；相同 shape 去重、稳定 ID 和碰撞处理。
- 用户读取元素 props、`cloneElement`、复用元素和直接调用 `View` 不得看到内部字段；测试 props 身份保留及丢失，并检查开发/生产模式、不同 bundle 和页面。身份丢失时必须回退，而不是传播陈旧 shape。
- 微信和 Web 双构建；alias/exclude、`.weapp.*`、路由页面和常规页面不回归。
- 对比关闭与开启的产物大小；验证模板编译、模板名称可见性、WXML 特殊字符和任意业务数据无法注入模板。

### 7.2 运行时差异测试

用同一测试页面分别运行基线和优化版本，规范化节点表示后比较可观察输出，而不是只比较两种内部 JSON 形状：

- 文本、默认和动态样式、布局节点顺序；数据从字符串/数字变到 `null`、空串、布尔、数组及恢复时的回退与重新命中。
- 多实例同构节点、兄弟项插入/删除/重排、重复挂载/卸载和路由切换；不发生数据串用、状态重置或多余业务求值。
- 允许/不允许的属性变化；通用 ↔ 专用来回切换，旧 shape 数据清理与 patch 应用完整性。
- 岛周围的点击、长按、嵌套事件、`onLayout`、ref、输入及动画继续执行原路径；segment 内外和深度边界行为一致。
- 在按下到抬起、长按等待或滚动过程中触发 shape ↔ 通用切换，检查事件取消、重复、目标与滚动位置；还要检查重建时的布局测量和原生视图状态。fake `Page` 不能替代这项真机验证。
- 组件卸载后不发送遗留 `setData`；页面与 segment 的独立更新无丢失、错投或重复。覆盖 segment 已提交更新后先 `detached`、后收到 `setData` 回调，以及同 ID 重挂载和页面卸载的情况。
- Web 原有渲染、事件和路由测试不变；如修改 Web 代码，还应按项目要求启动并通过浏览器验证。

### 7.3 微信验证

必须在开发者工具和至少一台 iOS、一台 Android 真机验证：首屏、更新、滚动、切换页面、事件、测量、嵌套和深层 segment，记录设备/基础库/微信版本与截图或日志。验证若依赖自动化选择器，应同时覆盖真实触摸；已有文档说明虚拟宿主内部自动化选择能力有限。任何尚未验证的平台须明确标注为未验证。

## 8. 阶段、验收和决策门槛

### M0：基线与测试卫生

- 确认并处理当前已复现的 tabBar 测试失败及 segment 迟到回调异常，再固定可复现的 Node 版本、依赖和数据；记录完整测试结果及问题处理状态。
- 建立可开关的 page/segment 指标采集及基准场景，输出对照数据；禁止上传业务数据。
- 完成标准：在当前运行时下复现以上各类指标，建立对照报告；不需要先修改默认渲染路径。

### M1：受限静态岛原型

- 增加微信专用 AST 分析、版本化 shape IR、专用模板生成、运行时匹配/回退以及 shape-aware diff。
- 范围严格限定为第 5 节，不支持事件或剪枝；功能默认关闭。
- 完成标准：第 7.1、7.2 节全部自动化通过，Web 不回归；未识别和运行期不匹配场景能够回退，报告命中率和开销。

### M2：真实性能与兼容性验证

- 在开发者工具、iOS/Android 真机运行第 6、7.3 节场景，报告 p50/p95、payload、构建大小和正确性。
- 完成标准：无已知正确性回归；目标场景存在可重复的收益，且该收益没有被构建体积或其他关键场景明显回归抵消。实验性建议门槛为：命中场景首屏估算 payload 中位数下降至少 15%，且对应交互延迟 p95 不劣化超过 5%；这些只是决策门槛，不是对所有应用的承诺。若未达到，先分析并调整或停止，而非默认开启。

### M3：决策与扩展

- 根据 M2 结果决定保持实验、扩大覆盖、研究静态样式或停止该方向。若存在有意义的回归，继续保持默认关闭。
- 只有在真实业务场景、稳定性和包体积预算均经验证后，才另行决定是否默认开启；支持用户关闭。
- 事件、布局测量、循环、条件、自定义组件和 React 子树剪枝，每项都需要独立的语义设计、回退策略与验收，不随 M1 自动开放。

## 9. 风险和待验证问题

| 风险 | 应对 |
| --- | --- |
| JSX 看起来静态，但运行时宿主结构变化 | AST 保守识别 + 实际结构校验 + 不重跑组件的回退 |
| 优化只减少数据量，却增加 JS 校验或微信模板开销 | 分开测 CPU、payload、渲染及端到端时间；不达标停止或收窄 |
| shape 过多导致 WXML/包体积膨胀 | 按 IR 去重、报告模板数和字节；设置预算及关闭开关 |
| 样式、布局或文本行为变化 | 第一阶段复用原运行时转换，不内联计算结果；差异测试和真机测量 |
| 事件、跨 segment 或模板 import 出错 | 初版不接管事件；深度边界回退；验证模板可见性和真实触摸 |
| 动态数据被嵌进 WXML，或统计暴露敏感信息 | 值只通过数据绑定传输；统计不记录值和绝对路径 |
| 编译依赖或 transform 与 rolldown、平台解析冲突 | 先验证调用时序、语法覆盖和源码映射，微信限定；保留原路径 |
| 基线已有失败被误归因 | 修复或单独跟踪已有 tabBar 失败，优化对照使用相同干净基线 |

需要在原型中验证：微信动态模板选择和共享 import 的可见性；实际 `setData` patch 从 shape 切换回通用节点时的删除/替换行为；shape 匹配的校验成本；目标业务的静态岛命中率。均为待验证问题，不作为既有事实。

## 10. 参考资料

- [Taro CompileMode RFC](https://github.com/NervJS/taro/discussions/14708)：设计动机、模板生成、动态部分及回退的提案。
- [Taro 4.3.3 源码中的 Webpack 实验开关](https://github.com/NervJS/taro/blob/912511918be92fbf656c375acd111070ef49817c/packages/taro-webpack5-runner/src/webpack/MiniWebpackModule.ts#L28-L36)、[静态剪枝快照](https://github.com/NervJS/taro/blob/912511918be92fbf656c375acd111070ef49817c/crates/swc_plugin_compile_mode/tests/__swc_snapshots__/src/tests/shake.rs/should_static_jsx_being_shaked.js)和[运行时批量更新](https://github.com/NervJS/taro/blob/912511918be92fbf656c375acd111070ef49817c/packages/taro-runtime/src/dom/root.ts#L84-L195)：固定在本地检视的提交，并非发布版本或设备验证。
- [Taro 半编译模式](https://docs.taro.zone/docs/complier-mode)：版本支持和使用限制，以具体安装版本为准。
- [Taro 4.0 Beta 发布介绍](https://juejin.cn/post/7330792655125463067)：Taro 4 的平台和半编译方向。
- [微信 setData 性能建议](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips/runtime_setData.html)及[数据更新方法](https://developers.weixin.qq.com/miniprogram/dev/framework/component-framework/data-updates.html)：使用前确认基础库、组件框架和实例能力，不能将回调直接等同于屏幕已绘制。
- [微信性能面板](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/panel.html)：记录其所显示指标的口径，不替代真实设备交互验证。
- [微信 WXML 模板与引用](https://developers.weixin.qq.com/miniprogram/dev/reference/wxml/import.html)：需结合当前基础库实测作用域。
- 项目 [`README.md`](../README.md)、[`SPEC.md`](../SPEC.md) 与 [`docs/wx-api-verification.md`](wx-api-verification.md)：当前能力、原始调研范围和已有开发者工具验证记录。

## 11. 实施和验证记录

- 已实现默认关闭的 `renderOptimization.staticIslands`、私有元数据、结构匹配和回退、shape diff、共享模板、编译期汇总报告以及可选 `renderOptimization.metrics`。指标仅向本地 `wx.__rnWeappMetrics` 回调发送数值，不上传数据。
- 已处理原 tabBar 测试的异步等待问题，以及 segment 卸载、重挂载或迟到查询回调导致的旧实例访问问题。Node v26.14.0 的一次完整测试为 184/184 通过；后续修改须重新执行。
- 微信开发者工具 iPhone 12/13 模拟器、基础库 3.18.1：验证了静态文本、样式更新、动态回退和恢复、双页面前后切换；既有验证页中 `onLayout`、跨 segment 的测量、嵌套点击及窗口列表滚动可用。自动化点击不等同真实触摸。
- 同一模拟器的单次探索采样：Showcase 首页首次 page payload 从 13563 降至 12379 字节，Dashboard 从 31970 降至 30379 字节；该组合示例的插桩产物从 427120 增至 439902 字节。并非多次配对或屏幕绘制性能，实际样例的 payload 降幅也不足以单独满足 M2 建议门槛。
- 2026-12-02 的 Node VM 探索基准：100 组交错配对、2 组预热、3 次构建采样；静态文本场景首次 page payload 中位数从 2152 降至 1820 字节，窗口列表从 8385 降至 7585 字节；未插桩产物从 272919 增至 277156 字节。静态文本场景的插桩 Node 耗时 p95 为 0.340 / 0.408 ms（基线 / 优化），仅用于排查，不能替代屏幕绘制或真机交互耗时。该结果来自固定 fixture 与 fake Page/Component，并非微信真机采样；不能据此宣称首屏或交互性能改善。
- Web showcase 在浏览器中验证了页面导航、布局状态切换和深层点击。
- 用户通过微信开发者工具预览，在真机手动验证静态岛验证页并反馈「没什么问题」；未记录设备型号、系统、微信/基础库版本及具体操作步骤，也未完成 iOS 与 Android 双平台矩阵、真实触摸期间切换、设备端 100 组配对 p95 和包体预算的完整验收。按本 Spec 的决策门槛，M2/M3 仍未满足，`staticIslands` 必须继续保持默认关闭，不能宣称双平台真机通过或性能提升。
