# Skyline 渲染可行性

建议把 Skyline 作为单页可选渲染后端做实验。先用同一份 React、WXML 和 `setData` 协议测引擎差异，再单独测 Skyline 列表。若收益只出现在原生列表，可以把支持范围收敛到特定页面和固定行模板。整个项目的默认后端等真机结果和兼容成本明确后再决定。

微信将 Skyline 定义为替代 WebView 的渲染引擎。对本仓库最值得验证的是相同数据提交后的布局、绘制与滚动体验。React 重渲染、树序列化和 diff 仍由现有运行时执行，视图侧加速以及它对跨层写入开销的影响需要分别观察。 [微信 Skyline 架构](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/introduction/overview.md) · [本项目提交路径](../../packages/runtime/src/runtime/page.ts#L20-L51)

本次查阅仓库 `0abc2b3` 的代码、已有测量和微信官方资料。已有渲染基线来自 Node VM，旧兼容报告也记录了 Skyline 尚未测试。本次未新增 IDE 或真机测量。微信开发者文档主站在调研工具中无法直接读取，下文同时使用微信官方 GitHub 的配置指南、示例和类型定义，版本口径不一致的地方保留为待验证项。 [渲染基线](../rendering-baseline.md#L1-L28) · [原兼容报告](../pawdays-compatibility-report.md#L462-L468) · [微信 Skyline 官方资料仓库](https://github.com/wechat-miniprogram/skyline-skills)

## 当前架构的接入点

| 接入点 | 仓库现状 | 实验影响 |
| --- | --- | --- |
| 构建配置 | `buildWeapp` 接收 `window`，页面路由映射到 TSX 入口。生成器逐页写 WXML 和只含 `rn-segment` 的页面 JSON，`app.json` 也没有 `renderer`、`componentFramework`、`lazyCodeLoading` 或 `rendererOptions`。 [构建入口](../../packages/cli/src/build.ts#L14-L44) · [页面产物](../../packages/cli/src/build/project.ts#L78-L128) · [全局产物](../../packages/cli/src/build/project.ts#L192-L207) | 初次实验只覆盖生成目录里的 JSON。产品化时再评估页面白名单及配置合并，优先复用显式路由。 |
| 数据协议 | Page 挂载 React 树，将变更合批后执行 `diffTree` 和 `setData`。WXML 以 `wx:for` 和宿主 ID 遍历，将宿主类型、属性和事件绑定到内置标签。 [Page 写入](../../packages/runtime/src/runtime/page.ts#L20-L94) · [WXML 模板](../../packages/cli/src/build/template.ts#L1-L5) · [节点分支](../../packages/cli/src/build/template.ts#L34-L79) | A/B 两组共用 JS、模板和数据协议。预期 React 与补丁体积大致相同，单独观察布局、绘制和回调变化。 |
| 深层树和布局 | 分段用递归注册的 `rn-segment`，设置 `virtualHost: true` 和 `styleIsolation: 'apply-shared'`。布局查询对 page 和 segment 各自的实例逐个执行 `boundingClientRect`。 [分段注册](../../packages/cli/src/build/project.ts#L82-L98) · [分段生命周期和事件](../../packages/runtime/src/runtime/segments.ts#L259-L294) · [布局查询](../../packages/runtime/src/runtime/segments.ts#L46-L69) | 先验收深树样式、跨段 `onLayout`、事件路由和快速卸载重挂。验证页面与分段边界不存在额外盒子。 |
| 滚动与列表 | `ScrollView` 生成 `scroll-view` 及其基础属性。现有属性白名单没有 `type`。横向或指定 `contentContainerStyle` 时会加内容 `View`。列表维护 JS 可见范围、批次和几何数据，输出行和前后 spacer。 [ScrollView 实现](../../packages/components/src/components/primitives.ts#L157-L261) · [scroll-view 属性表](../../packages/host-spec/src/host.ts#L185-L204) · [列表范围计算](../../packages/components/src/components/lists.ts#L109-L226) · [列表输出](../../packages/components/src/components/lists.ts#L402-L447) | 切换引擎后仍由现有 JS 列表生成窗口。先看哪些行是 `scroll-view` 的直接子节点，再决定是否做原生模式。 |
| 导航 | 运行时以 `wx.navigateTo`、`wx.redirectTo`、`wx.switchTab`、`wx.navigateBack` 管理页面栈，Expo Router shim 用 `wx.setNavigationBarTitle` 写原生标题。 [路由运行时](../../packages/runtime/src/router/router.ts#L296-L347) · [返回路径](../../packages/runtime/src/router/router.ts#L365-L435) · [标题实现](../../packages/shims/src/shims/expo-router.ts#L77-L105) | 实验两组使用同一个自绘导航。走到产品化时需接通动态标题、胶囊和安全区，验证跨引擎跳转、返回滚动位置和页面焦点。 |

## 官方约束与需要验证的兼容性

### 配置、版本与降级

- 微信支持应用级默认后端和页面级 `renderer` 覆盖，官方迁移材料也列出分包粒度。单页实验让应用默认保持 WebView，在实验页写 `renderer: "skyline"`、`componentFramework: "glass-easel"`、`navigationStyle: "custom"`，应用配置开启 `lazyCodeLoading: "requiredComponents"`。两组都禁用页面滚动，以内部 `scroll-view` 承担滚动，并保留生成器写入的 `usingComponents`。 [微信全局配置](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-config/references/app-config.md) · [微信页面配置](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-config/references/page-config.md) · [混合渲染](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/migration/compatibility.md#常见问题-faq)
- 官方配置资料将页面 `renderer` 字段标为基础库 2.30.4+，页面 `rendererOptions` 标为 3.1.0+。官方概览和发布指南以 iOS/Android 微信 8.0.40、基础库 3.0.2 为起点，兼容页另列了更早的客户端版本。第一轮选两台实际可启用 Skyline 的手机，并统一把实验配置窗口下限设在 3.1.0 或更高。这个实验下限是为了收敛环境，生产覆盖范围要按目标用户和实际能力重新验证。 [配置版本](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-config/references/page-config.md#rendereroptions页面级覆盖) · [官方概览](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/SKILL.md#环境要求) · [官方兼容页](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/migration/compatibility.md#平台支持情况)
- 微信发布材料说明，不支持的版本可退回 WebView，新增特性要有对应降级。实验环境可设置 `rendererOptions.skyline.disableABTest` 和 `sdkVersionBegin/End`，避免样本受分组影响。用 Page 的 `this.renderer` 确认当前页后端，用可用时的 `wx.getSkylineInfoSync()` 记录引擎版本和未启用原因。未启用的样本记为降级覆盖，无需计入 Skyline 性能样本。在正式灰度前保留 WebView 产物和页面路径。 [发布与回滚](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/migration/release.md) · [Page.renderer 官方定义](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.page.d.ts#L196-L206) · [能力查询](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/api/getSkylineInfo.md)
- 开发者工具可在 `project.private.config.json` 中设 `setting.skylineRenderEnable: true`。它控制本地调试，实际页面后端继续从页面实例读取。 [微信项目调试配置](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-config/references/project-config.md#settingskylinerenderenable)

### 宿主、样式与接口

| 范围 | 优先验证 |
| --- | --- |
| RN 布局 | 现有 `View` 已显式输出 flex、column、`flexShrink: 0` 和相对定位，应用 WXSS 还为宿主设置 border-box。Skyline 的 flex 默认值只能说明部分默认行为相近。先固定 `defaultDisplayBlock`、`defaultContentBox`、`tagNameStyleIsolation` 的兼容配置，再用截图与测量对比 flex shrink/wrap、百分比、绝对定位、裁剪、盒模型和安全区。 [View 默认值](../../packages/components/src/components/primitives.ts#L5-L13) · [全局 WXSS](../../packages/cli/src/build/project.ts#L13-L26) · [微信配置项](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-config/references/app-config.md#rendereroptions) |
| 文本和视觉 | `Text.numberOfLines` 目前依赖 `-webkit-box` 和 `-webkit-line-clamp`，微信 Skyline 文本指南提供 `max-lines` 和 `overflow`。先验证中文、英文、emoji 的折行和尾部省略，再决定是否做 Skyline 专用映射。组件还会输出可组合 `filter` 和 `drop-shadow`，官方资料列出 Skyline 滤镜限制。把阴影、圆角裁剪和 `gap` 列为截图用例，记录 Skyline 版本。 [文本组件](../../packages/components/src/components/primitives.ts#L66-L99) · [滤镜输出](../../packages/components/src/components/styles.ts#L110-L128) · [样式转换](../../packages/components/src/components/styles.ts#L218-L271) · [微信文本指南](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-components/references/media/text.md) · [微信 WXSS 与版本变化](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-wxss/SKILL.md) · [Skyline 更新日志](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/changelog/changelog.md) |
| 触摸和测量 | 现有 `pointerEvents` 兼有内联样式、父子标签选择器和事件分发，`onLayout` 依赖 selector query。须用真实触摸跑 `none`、`box-none`、`box-only`、长按和深层点击，校对可见行及 segment 内 `onLayout` 的坐标。微信资料提示按需渲染的离屏节点可能取不到矩形，需覆盖快速滚动、列表变长/缩短和离屏后回到原位。 [Pointer 样式和事件约定](../components.md#L3-L9) · [布局合同](../components.md#L35-L37) · [微信兼容说明](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/migration/compatibility.md) |
| 微信原生能力 | 按微信官方组件表，`web-view` 页面使用 WebView，`progress` 也列在未支持项，直接影响 `ProgressBarAndroid` 的确定进度变体。`map`、`video`、`camera` 和 `canvas` 需要真机检查，视频投屏属于官方表列明的差异。对业务使用的 `picker`、`button open-type` 和媒体组件按权限验收，检查细分属性、事件 detail、原生 context、前后台切换及错误回调。用存储、窗口信息做逻辑层冒烟，用 selector query、导航、媒体 context 验收页面绑定接口。 [宿主清单](../../packages/host-spec/src/host.ts#L42-L204) · [进度条实现](../../packages/components/src/components/primitives.ts#L501-L512) · [仓库原生组件验收现状](../components.md#L83-L99) · [微信组件支持表](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/introduction/component-support.md) |

## 列表与动画能力的边界

- `scroll-view type="list"` 按直接子节点做在屏渲染。已有列表若被单个内容 `View` 或分段包住，应先看编译产物和运行节点树，再根据实际边界评估收益。即使微信少做视图工作，已有全量 React 负载还是会创建和序列化宿主子树。 [微信 scroll-view](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-components/references/scroll/scroll-view.md) · [现有内容包裹](../../packages/components/src/components/primitives.ts#L203-L261) · [现有页面渲染协议](../../packages/runtime/src/runtime/page.ts#L33-L51)
- `grid-view` 用于对齐网格/瀑布流，微信资料要求使用 `scroll-view type="custom"` 的直接子层或资料指定的 `sticky-section` 子层。官方还在该滚动模式列出 `list-builder` 和 `grid-builder`，并记录过 builder 模式的引擎版本更新。将 `grid-view` 当布局实验，将 `list-builder` 当回收实验。后者先用写死的原生 WXML 行模板验证行数据绑定、创建/销毁、滚动缓冲及定高再到变高，确认目标基础库和降级行为。当前通用模板的属性表和孩子分支均没有专门接入这些宿主，能否维持自由 `renderItem`、组件本地状态与 RN 风格 ref 属于设计和验证问题。 [微信网格文档](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-components/references/scroll/list-grid-view.md) · [微信滚动模式](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-components/references/scroll/scroll-view.md) · [微信 list-builder 文档入口](https://developers.weixin.qq.com/miniprogram/dev/component/list-builder.html) · [模板孩子分支](../../packages/cli/src/build/template.ts#L34-L55)
- 微信 worklet 可在 UI 线程驱动选择器所指节点的动画，使用共享值和线程切换 API，微信也提供编译插件。仓库的 `Animated` 目前以 JS 定时器驱动，切换引擎后仍执行原代码。若要测手势动画收益，另起一组原生 worklet 对现有 JS 动画的测试，检查生命周期取消、手势打断、线程回调和降级。RN Reanimated 兼容性需要自己的 API 合约验证。 [仓库动画实现](../../packages/components/src/components/animated.ts#L142-L173) · [已知动画适配范围](../expo-weapp-research/docs/compatibility-matrix.md#L55-L62) · [微信 worklet 指南](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-worklet/SKILL.md) · [微信 worklet 编译插件](https://github.com/wechat-miniprogram/babel-plugin-worklet)

## 对照实验与决策门槛

引擎对照沿用当前 Page/segment 补丁。若测试指向 React 或补丁传输，可用列表调研的分项数据定位；若试点页面依赖本地微信组件，再对该组件加做桥接验收。 [列表补丁复测](list-diff-patch.md#本次复测2026-12-05) · [原生组件桥接验收](native-bridge.md#实验与去留条件)

下面的数值是建议的实验门槛，记录第一轮结果前确认口径。可复用现有合成 fixture 的 1,000 行稳定 key 负载、窗口列表和深树检查。历史记录里 P1-2 的中插 JSON 估算从 555,565 B 降至 289,581 B，删除为 555,013 B，说明桥接工作负载要作为两组共同的输入。 [基准场景](../rendering-baseline.md#L20-L36) · [P1-2 测量](../rendering-baseline.md#L109-L131)

### 第一轮测引擎

1. 从当前版本用 `pnpm run build` 和 facade CLI 构建一份实验页，再复制小程序输出为 A、B 两份。两组统一 glass-easel、按需注入、自绘导航、页级滚动策略以及 JS、WXML、WXSS、资源和优化开关。在两组 `app.json` 中写同一份 `rendererOptions.skyline`，实验页 JSON 的 `renderer` 分别写 `"webview"` 与 `"skyline"`。先编译检查共享模板中的原生标签分支，包括当前页面没有实际渲染的分支。若必须添加共同的 `scroll-view` 配置或收窄共用模板，两组同步改动再核对产物哈希。额外保留原样 WebView 产物，测启用 glass-easel 等共同配置的影响。 [构建命令入口](../../package.json#L25-L42) · [CLI 配置路径](../../packages/cli/src/cli.ts#L6-L20) · [共享模板](../../packages/cli/src/build/template.ts#L34-L67) · [微信迁移检查工具](https://github.com/wechat-miniprogram/skylint)
2. 先用无滚动的静态布局页测冷打开、热进入和文本更新。滚动组复用相同的单个内容 `View`，避免把各行暴露为 `scroll-view type="list"` 的直接子节点。若兼容配置仍带来不同的滚动机制，滚动组记录为实际页面迁移效果，引擎对照以无滚动组为准。列表复用同一套 100 和 1,000 行数据，测固定手势滚动、头/中/尾插删、相邻交换和滚回原位，再补实际窗口列表及输入、覆盖层、深树、导航组合页。验证行键、滚动锚点、点击与刷新回调、焦点与输入值、返回状态与导航标题。第一次真机覆盖 iOS 和一台中低端 Android，有资源时加入第二档 Android 及目标旧客户端或鸿蒙。开发者工具用于编译和功能检查。 [微信直接子节点按需规则](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-components/references/scroll/scroll-view.md)
3. 同一设备内 A/B 交替并平衡先后顺序。先预热 5 对，每项用至少 30 对热样本和 20 对冷样本筛选。用于 p95 门槛决策的负载，在各目标设备上补到各口径至少 100 对有效样本。将小程序重启、页面热进入和资源缓存状态分开记录，按同一口径成对比较。锁定微信与基础库，使用本地资源固定数据和显示刷新率，并记录设备、系统、实际后端及未启用原因。用可重放的手势与设备帧时间或高帧率录制核对长短滚动。普通更新记录事件到 `setData` 回调及到目标可见帧两个口径，首屏以预定关键内容首次完整可见为准。
4. 主表用关闭埋点的构建，保留 p50/p95、逐设备配对差值、卡帧比例、峰值内存和离页后内存。执行前在两组约定卡帧口径，例如滚动段中帧间隔超过 1.5 倍设备刷新周期的比例。另用开埋点产物记录 React、序列化、diff、page/segment `setData` 次数、路径和 JSON 字节估算。把版本、配置差异、原始样本和关键截图留给复核。 [现有数值埋点](../../packages/runtime/src/runtime/metrics.ts#L1-L28) · [基线指标口径](../rendering-baseline.md#L20-L28)

### 第二轮测原生列表

1. 固定 Skyline 和相同数据，比较现有 `FlatList`、直接子行的 `scroll-view type="list"`、原生 WXML `list-builder`，网格业务再增加 `grid-view` 对照。保留 WebView 的窗口列表这一实际回退路径。所有组固定行结构、图片与交互复杂度，分别测定高、变高、跨屏跳转、内容增长和中间插删。记录实际 React 宿主行数、可见行数、原生行创建/销毁、滚动锚点和总逻辑层数据量。仅渲染可见节点的能力和减少 React/数据开销是两个独立的观察项。
2. 验收刷新/触底事件、`scrollToIndex` 类行为、可见性通知、稳定 ID 和行状态。重点覆盖快速来回滚动时复用行的点击、选中、编辑状态和异步图片归属，及先插/删再返回当前页时的位置。原生专用列表所需的语义超出现有适配时，选用专用组件合同，按目标业务列出是否可接受。

### 继续、停止与退回条件

| 决定 | 建议条件 |
| --- | --- |
| 进入单页试点 | 第一轮在中低端 Android 的主指标达到预先选定的改善门槛。滚动作为主指标时，卡帧比例下降至少 20% 且至少下降 2 个百分点。首屏作为主指标时，首个完整可见帧 p95 缩短至少 15% 且至少缩短 20 ms。同机复测方向一致，iOS 和其余关键任务 p95 退化不超过 10%，峰值内存增幅不超过 10%。布局测试点的几何差异控制在 2 个逻辑像素内，文本换行、触摸、输入、导航和必需微信原生能力均通过验收。 |
| 只试点专用列表 | 引擎切换收益低于门槛，但第二轮相对 Skyline 上现有 `FlatList` 达到滚动门槛，且行状态、跳转、动态行高、数据更新和 WebView 降级通过。专用列表限定在兑现这些语义的页面。 |
| 保留 WebView | 关键交互或原生能力出现无法接受的退化，实际 Skyline 启用覆盖不足，或性能差异落在样本噪声内。若兼容改动需要改变通用 RN 组件合约，也先把实验限定在相关页面。 |

试点回滚保留两级。若使用了微信的 AB 实验，可切回 WebView 组。构建回退时移除实验页 Skyline 覆盖，或显式生成 WebView 配置，恢复现有 `FlatList` WXML 路径。依赖 `web-view` 或其他尚未通过验收的原生能力的页面保留 WebView，路由参数与业务数据结构沿用同一套协议。若旧环境连带专用标签的产物都无法加载，使用独立的 WebView 页面入口。若根据能力选择列表实现，切换前确认页面实际后端和所需接口。 [微信灰度与回滚](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-overview/references/migration/release.md#三监控与回滚) · [微信页面级覆盖](https://github.com/wechat-miniprogram/skyline-skills/blob/master/skills/skyline-config/references/page-config.md#renderer页面级覆盖)
