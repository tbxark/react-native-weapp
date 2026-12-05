# 微信自定义组件与插件桥接

建议先验证构建期声明的本地叶子组件。React 管理父级状态，微信组件管理自己的模板和局部交互，通过属性和事件交换数据。有实际组件复用需求时，这条路径值得先做一个最小原型；若目标只有提速，优先验证实际热点的耗时分布。

基于仓库提交 `0abc2b3`。本文沿用既有构建设计，细化调用契约、事件归属及真机验收。[已有的 `usingComponents` 可行性设计](../components.md#构建期-usingcomponents-的可行性)

## 现有能力与缺口

| 能力 | 仓库现状与接入点 |
| --- | --- |
| `wx.*` JS API | `react-native-weapp/wx` 已封装订阅消息、支付、启动参数等。微信构建从 `wx` 获取 API，Web 下返回明确的不可用结果。这类 JS 调用无需注册渲染宿主。[wx.ts:20–23](../../packages/components/src/wx.ts#L20-L23)、[wx.ts:59–102](../../packages/components/src/wx.ts#L59-L102) |
| 微信内建标签 | `WeappNative` 仅接受 `map`、`video`、`web-view`，按静态宿主表过滤 WXML 属性、复制可传输值、把事件包装成含 `nativeEvent` 的对象。模板生成器在各深度写入字面标签。Web 对地图和网页容器显示占位，视频使用 HTML 媒体。[wx.ts:254–327](../../packages/components/src/wx.ts#L254-L327)、[template.ts:34–67](../../packages/cli/src/build/template.ts#L34-L67)、[web.ts:97–115](../../packages/web/src/web/web.ts#L97-L115) |
| 本地或 npm 交付的自定义组件 | `requireNativeComponent(name)` 和 `codegenNativeComponent(name)` 的公开类型接受名称，实际实现忽略名称并渲染 RN `View`。reconciler 拒绝静态宿主表以外的标签，生成器只注册框架自己的 `rn-segment`，页面和递归 segment 共用同一 WXML 模板。[index.d.ts:703–704](../../types/index.d.ts#L703-L704)、[rn-extra.ts:168–169](../../packages/components/src/apis/rn-extra.ts#L168-L169)、[native-component.ts:1–8](../../packages/components/src/native-component.ts#L1-L8)、[renderer.ts:327–333](../../packages/runtime/src/runtime/renderer.ts#L327-L333)、[project.ts:78–126](../../packages/cli/src/build/project.ts#L78-L126)、[template.ts:70–79](../../packages/cli/src/build/template.ts#L70-L79) |
| 第三方微信插件组件 | 微信工具链将 `app.json.plugins`、`usingComponents` 中的 `plugin://` 和 `requirePlugin` 视为不同接入位置，官方类型中的 `requirePlugin` 用于读取插件对外暴露的 JS 接口。生成的 `app.json` 目前没有插件配置入口。插件公开组件名、最低基础库、开发 AppID 的权限和实例访问均须针对目标插件核验。[微信项目工具文档](https://github.com/wechat-miniprogram/ai-mode-skills/blob/master/wxa-skills-generate/SKILL.md)、[微信官方 API 类型](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/index.d.ts)、[微信使用插件说明](https://developers.weixin.qq.com/miniprogram/dev/framework/plugin/using.html)、[project.ts:192–207](../../packages/cli/src/build/project.ts#L192-L207) |

当前事件从 Page 或 `rn-segment` 的 `event.currentTarget.dataset.nodeId` 进入逻辑树。renderer 用节点 ID 查当前回调，检查节点是否可见，并对部分事件执行祖先去重、长按跟踪和同步 flush。序列化只传宿主数据，回调留在逻辑层。renderer 公布的 host ref 指向自己的节点记录。静态岛当前仍运行 React，编译范围为可证明的部分 `View` / `Text`，独立于这套桥接。[page.ts:60–66、93–94](../../packages/runtime/src/runtime/page.ts#L60-L94)、[segments.ts:259–294](../../packages/runtime/src/runtime/segments.ts#L259-L294)、[renderer.ts:143–199](../../packages/runtime/src/runtime/renderer.ts#L143-L199)、[renderer.ts:275–280](../../packages/runtime/src/runtime/renderer.ts#L275-L280)、[renderer.ts:587–621](../../packages/runtime/src/runtime/renderer.ts#L587-L621)、[静态岛范围](../static-islands.md#实验性静态岛)

在 Node v26.14.0 上用已有 `dist` 复跑以下用例，结果为 9 通过、0 失败，含 3 个集成子用例。验证了内建标签在 16 层模板中的映射、Page 和递归 segment 中的模拟事件、Web 占位和既有 RN deep import 兼容。真机组件解析、生命周期和插件权限待验证。[host-consistency.test.ts:14–58](../../test/host-consistency.test.ts#L14-L58)、[package.test.ts:1016](../../test/package.test.ts#L1016)、[pipeline.test.ts:425](../../test/pipeline.test.ts#L425)、[weapp-native.test.ts:231–289](../../test/weapp-native.test.ts#L231-L289)

```sh
node --import tsx --test --test-name-pattern 'WeappNative|every host attribute|Web tag mapping|deep trees are split|deep React Native imports' test/weapp-native.test.ts test/host-consistency.test.ts test/package.test.ts test/pipeline.test.ts
```

## 微信契约与 Rax 参考

- 微信在调用方 JSON 中通过 `usingComponents` 声明标签别名与组件路径，页面与自定义组件都可拥有声明。全局声明也是平台选项。首轮实验建议在共享模板的每个生成页面和 `rn-segment` 中显式生成同一份声明，便于定位递归作用域差异。[腾讯自定义组件文档](https://www.tencentcloud.com/document/product/1219/61735)、[微信官方示例的全局声明](https://github.com/wechat-miniprogram/miniprogram-demo/blob/master/miniprogram/app.json)
- 微信的 `properties`、`triggerEvent(name, detail, options)`、`<slot>` 和组件实例各有独立生命周期及边界。事件的 `bubbles`、`composed`、`capturePhase` 默认均为 `false`。多槽与动态槽属不同能力，官方类型把动态槽限定在 glass-easel。组件样式隔离、外部样式类和虚拟宿主也需要单独验证。[腾讯自定义组件文档](https://www.tencentcloud.com/document/product/1219/61735)、[微信官方组件类型](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.component.d.ts)
- Rax 项目列有运行时接入本地组件、npm 组件、插件组件与编译时组件的示例。它的工程说明描述了构建扫描使用的属性和事件、生成递归模板，再以节点 ID 查找事件处理器；其 DOM 模拟层属于 Rax 自身。可借鉴构建和运行时共用元数据的做法，首版以显式声明代替 JSX 扫描。已核对 Rax 源码仓库的目录与维护者说明，具体构建插件文件未取得，Rax 的事件细节、slot 和边界性能仍未复核。[Rax 示例索引](https://github.com/raxjs/miniapp/tree/master/examples#示例说明)、[Rax 运行时包说明](https://github.com/raxjs/miniapp/tree/master/packages/miniapp-render)、[Rax 工程说明](https://developer.aliyun.com/article/779887)

## 建议的首版契约

1. **显式注册。** 在 `weapp.config.mjs` 声明别名、本地组件入口、WXML 属性名和事件名。业务通过 `react-native-weapp/wx` 的独立入口（例如 `WeappCustomComponent`）选择注册的组件，防止第三方库中同名的 RN 原生组件被错误映射。标签限定为小写，拒绝保留名、重复配置、非法名称、路径越界和产物碰撞。属性名还要检查生成器拥有的 `id`、`class`、`style`、`data-node-id` 和事件绑定前缀。[既有设计与输入边界](../components.md#构建期-usingcomponents-的可行性)
2. **共用构建清单。** 用规范化后的同一清单生成字面标签、每个模板深度的属性和事件绑定、页面 JSON 和 `rn-segment` JSON。先使用已打包成微信组件的本地目录，在 staging 保留内部相对路径、依赖和资源。入口和本地依赖缺失时，在产物替换前报错。运行时以每次 mount 的只读清单验证宿主，普通页面和 Expo Router 适配共用同一契约，避免共享可变注册表造成构建间或页面间串用。[build.ts:234–268](../../packages/cli/src/build.ts#L234-L268)、[build.ts:295–312](../../packages/cli/src/build.ts#L295-L312)、[router/page.ts:167–176](../../packages/runtime/src/router/page.ts#L167-L176)、[renderer.ts:328–333](../../packages/runtime/src/runtime/renderer.ts#L328-L333)
3. **属性与样式。** 仅传声明过的 WXML 属性，按 JSON 值限制进行校验和快照复制，显式定义省略与 `null` 的区别。复用现有节点 `attributes` 传递方式，允许微信组件自身解释类型与默认值。现有 diff 在属性变化时发送完整属性对象，故大型嵌套属性的单字段更新仍可能形成大补丁。验收时检查移除属性后组件所见值，支持范围要以实际复位行为为准。首版样式只约定外层盒，组件内部主题由组件配置控制。[wx.ts:254–280、302–327](../../packages/components/src/wx.ts#L254-L327)、[diff.ts:3–5、28–38](../../packages/runtime/src/runtime/diff.ts#L3-L38)、[微信官方组件类型](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.component.d.ts)
4. **事件与节点身份。** 字面 `bind` 接收已声明的自定义事件，保留微信 `detail`，通过节点 ID 查找最新回调。采用独立宿主类型区分标签别名，别名变更触发重挂载。现有普通事件链路以节点 ID 查找可见节点，Page/segment owner 和当前 attachment 校验是新桥接的设计要求。对于同一逻辑节点在同一 owner 下重新生成的微信实例，优先使用可区分的实例凭据拒绝旧事件。若目标组件无法提供凭据，真机实验需覆盖延迟事件与重挂载交错，再按观察结果限定支持场景。首轮仅承诺直接绑定事件，同名内建 `tap` / `input` 的特殊语义、捕获、跨边界传播和 RN 事件取消需单独定义并验证。[renderer.ts:17–44](../../packages/runtime/src/runtime/renderer.ts#L17-L44)、[renderer.ts:143–147](../../packages/runtime/src/runtime/renderer.ts#L143-L147)、[renderer.ts:214–249](../../packages/runtime/src/runtime/renderer.ts#L214-L249)、[renderer.ts:587–621](../../packages/runtime/src/runtime/renderer.ts#L587-L621)、[segments.ts:259–294](../../packages/runtime/src/runtime/segments.ts#L259-L294)
5. **叶子与平台降级。** 首版仅支持叶子组件、声明式属性和事件。传入非空 `children`、slot 请求、`generics` 或命令式 ref 时，给出类型或运行时诊断。Web 选择业务显式提供的 React 替代组件，默认显示有文字的无交互占位。以后若需传递内容，先明确默认 slot 的节点与分段归属，再验证命名 slot、样式隔离和事件穿越。若需 ref，先证明最近的 Page 或 segment 能在微信实例就绪后找到组件，再暴露双方约定的方法，并在卸载或移动时使旧句柄失效。RN host ref、微信原生实例和插件导出对象各有自己的访问契约。[renderer.ts:275–280](../../packages/runtime/src/runtime/renderer.ts#L275-L280)、[web.ts:97–104](../../packages/web/src/web/web.ts#L97-L104)、[微信官方实例选择与导出类型](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.component.d.ts)

| 实现路线 | 取舍与适用条件 |
| --- | --- |
| 每个目标写专用适配 | 通用代码少，组件属性、事件和 Web 降级按目标验证。只有一个明确目标时，可以先用同一份注册契约的单组件原型验证作用域及语义。 |
| 显式注册通用叶子组件 | 建议作为最小可复用方案。构建期限定标签和属性，React 父节点仍可动态条件渲染、列表增删和换 props。共享模板每层多出每个注册标签的一条分支，候选变多后应实测产物体积和首屏。 |
| 根据 JSX / package metadata 扫描 | 适合大量已有组件及稳定的导入约定。需要证明 re-export、别名、属性 spread、依赖发现、Web 分端的行为，有真实接入规模后再评估自动发现。 |
| 接入插件与实例能力 | 本地语义达标后，选一个已授权插件复测 `plugins`、`plugin://别名/公开组件名`、页面与 segment 注册、Web 降级；`requirePlugin` 的 JS 接口另外验收。组件 ref 先按不可用设计，只有目标插件明确导出实例能力时再验证。 [微信使用插件](https://developers.weixin.qq.com/miniprogram/dev/framework/plugin/using.html) |

## 性能与 Hooks

React 包装组件可以照常使用 React Hooks。原生 `Component` 内部拥有独立的 `data`、属性观察和 `lifetimes`，React Hooks 要在 React 正在渲染的函数组件中调用。若实验要用 Rezor 类的 Hooks，需要明确它提供的是哪种原生状态运行时，以及实例销毁时如何清理。首轮只比较微信 `Component` 自有状态，保持变量可控。[React Hooks 规则](https://react.dev/warnings/invalid-hook-call-warning)、[微信组件类型与生命周期](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.component.d.ts)

性能假设是把高频、局部的状态移进组件内部，减少 React 父树的提交。父 props 更新和回传 React 的事件仍走运行时；原生组件内部的更新仍有自己的 `setData` 与视图开销。只更换宿主标签、持续把所有中间状态回写给父级时，收益待测。现有埋点只记录框架 Page/segment 的 `setData` JSON 字节估算，实验需给原生组件自己的更新埋点，另测设备上的点击到可见响应、滚动帧时间或掉帧。[page.ts:33–50](../../packages/runtime/src/runtime/page.ts#L33-L50)、[segments.ts:215–257](../../packages/runtime/src/runtime/segments.ts#L215-L257)、[性能统计边界](../static-islands.md#性能记录与正确性分开)

## 实验与去留条件

首次桥接验收固定使用 WebView。计划在 Skyline 页面复用同一组件时，按该引擎的布局、事件和原生上下文检查项重跑。 [Skyline 兼容性检查](skyline.md#宿主样式与接口)

1. **验证最小同构面。** 写一个本地计数器，含带默认值的 `label`、`disabled` 和对象属性，点击触发 `countchange`，记录附着和卸载顺序。用最小手写微信 Page 作为原生对照，在普通 RN Page、Expo Router 页面及至少两层递归 segment 中各运行。检视所有 16 层模板、每个消费者 JSON 和 staging 文件闭包。额外重复构建一个无注册页面，确认清单和产物隔离；非法声明应保留上一个有效构建。
2. **先过正确性。** VM 验证 props 序列化、回调更新、卸载清理和 Web 替代组件，随后在开发者工具及目标 iOS / Android 微信验证原生显示。按顺序覆盖 `false`、`0`、空串、`null`、省略值和对象更新，组件状态符合预期；重复挂载、路由往返、key 重排、跨 segment 及延迟事件要保持目标正确。建议每个 Page/segment 场景连续触发 100 次，已启用事件恰好收到 100 次，卸载实例收到的回调数为 0。
3. **独立测热点。** 在同一 WebView 渲染器、设备和数据上比较 A 全 React、B 桥接且由 React 管理每次更新、C 桥接且组件内部更新并只发结果。B 与 A 比较边界成本，C 与 B 比较状态下沉。三组维持外部可见行为一致，记录首屏、包大小、React render/commit、分作用域更新次数和字节、点击到可见响应 p50/p95。先做至少 20 组交错配对探索，使用 p95 决策时做至少 100 组配对，每个设备独立报告。建议仅在 A/B/C 正确性成立、C 在 Android 与 iOS 的目标热点均降低 p95 至少 20%、且首屏 p95 上升不超过 5% 时作为性能路线推进；这些百分比属于建议门槛，记录绝对毫秒和采样精度后再定。
4. **控制投入和回滚。** 若真实需求是复用微信组件，正确性通过即可考虑保留显式接入，性能判断独立。若递归 segment 无法稳定解析注册或派发事件，先保留单页原型和已有业务替代组件。回滚时移除该注册并切回业务替代实现，重建后检查附加的 WXML 分支、组件文件、JSON 注册与插件条目均已撤下。槽、ref、npm 解析、插件授权和 Skyline 视为单独的按需验收项。
