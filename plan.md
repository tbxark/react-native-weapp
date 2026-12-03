# react-native-weapp 后续规划(plan.md)

> 面向执行本计划的 agent。先读 `CLAUDE.md`(架构与命令)、`docs/rendering-optimization-spec.md`(性能背景)。
> 写于 2026-12-03,基线提交 `57cac5a`。每个阶段独立可交付;按编号顺序执行,每个任务完成后跑 `npm test` 和 `npm run typecheck`。
> 除非用户要求,不要提交 commit,不要改动 `SPEC.md`、`expo-weapp-research/`。

## 0. 背景速览(已核实)

- 项目把 RN/Expo 应用编译成真正的微信小程序。运行时是自定义 `react-reconciler` 宿主(`src/renderer.ts`),
  commit 后序列化为节点树,经 `src/diff.ts` 生成 `setData` 路径补丁(`src/page.ts`)。
- WXML 不能动态,**`src/host.ts` 是跨越 `setData` 边界的属性/事件唯一白名单**,`src/template.ts` 据此生成 `templates/node.wxml`,
  Web 侧在 `src/web.ts`(`tags` 映射)同步。新增宿主属性/事件必须同时改 `host.ts`、`web.ts`,并保证 Web 预览不坏。
- 模板递归深度上限 `templateDepth = 16`,更深子树拆成 `rn-segment` 自定义组件(`src/segments.ts`)。
- 现有 shim 见 `src/shims/index.ts` 的 `shimMap`(约 25 个)。没有 camera/av/video/location/clipboard/sharing/notifications/web-browser/media-library。
- 目前**没有**任何 `wx.login`、`openType`、分享相关代码(`grep` 为空)。`Button`(`src/primitives.ts:208`)只支持 `disabled` 与 `hover-class`。
- **基线(2026-12-03,Node v26.14.0)**:`npm test` 339 项全部通过。`rendering-optimization-spec.md` 里记录的
  `router-integration.test.ts:494` 失败**现已不复现**,该文档需要更新(见 P0-1)。
- 约定:TypeScript 源码在 `src/`,`tsc` 编译到 `dist/`,测试需先 `npm run build`;`types/index.d.ts` 手写,新增导出要同步;
  README/`docs/shims.md` 的兼容表要与 shim 变更同步;`Platform.OS` 恒为 `'weapp'`。

### 对性能现状的更正(重要)

最初的判断是"每次 commit 序列化整棵树",**不准确**。实际情况:

- `renderer.ts` 已有 dirty 位 + 子树缓存:`markDirty` 沿父链上标,`serialize` 对未变的子树直接返回 `node.cache`;
  `diff.ts` 用 `before === after` 引用相等快速跳过未变子树。所以未变化的分支已经是 O(1)。
- 真正可能的开销在别处,**必须先量化再优化**:
  1. React 层:用户组件在状态变更时整体重新执行(RN 组件如 `View`/`Text` 每次都重算 `toMiniStyle`),这是"重新渲染整个组件树"体感的主要来源。
  2. `diffChildren` 在"非追加"的长度变化或重排时直接 `patch[path] = next`,整个 children 数组(含完整节点)过 `setData`。
  3. `diffChildren` 的 append 检测 `previous.every(...)` 是 O(n)。
  4. dirty 路径上 `serialize` 每次重建 `cls`(含 `node.children.some(...)`)和对象。
  5. 动画(`animated.ts`)每帧一次 React commit + `setData`。

## P0. 清地基(预计 1–2 周)

### P0-1 校准基线与文档
- 重跑 `npm test`,确认 339/339 通过;更新 `docs/rendering-optimization-spec.md` §2.2 里"130 项中 129 项通过 / router-integration:494 失败"的陈述,
  注明该用例在当前提交已通过(记录 Node 版本)。
- 复查 `src/segments.ts` 的 `detached`(约第 249 行)与 `isCurrentSegment`(第 142 行 `instance.properties.segment`):
  spec 声称 `detached` 后读 `properties` 会抛 `TypeError`。用 fake `wx` 写一个回归测试(放入 `test/runtime-batching.test.ts` 或新文件)复现;
  若复现则修复(例如在 `detached` 前缓存 segment id,或判空),不复现则在 spec 中删除该描述。

### P0-2 拆分 `src/build.ts`(713 行)
- 按职责拆出:入口生成/staging、`modulePolicyPlugin`(alias/shim/exclude/扩展名顺序)、`imagesPlugin`(资源 hash)、env/define 常量、web 构建。
- 纯重构:不改行为;`test/pipeline.test.ts`、`router-integration.test.ts`、`shims-integration.test.ts`、`package.test.ts` 必须保持通过。
- 保持 `buildWeapp(config, cwd)` 公开签名与 `.react-native-weapp` marker 语义。

### P0-3 `src/` 目录分层(为 monorepo 铺路)
- 建议目录:`runtime/`(renderer、page、diff、segments、host、metrics)、`components/`(primitives、lists、platform-components、animated)、
  `apis/`(apis、rn-extra)、`build/`、`shims/`、`router/`、`web/`。
- 只移动文件并修正 import,保留 `src/index.ts` 作为 `react-native` 别名入口;`package.json` 的 `exports`、`types/` 不变。
- 确认 `scripts/`(benchmark)与测试里对 `src/` 的直接 import 一并更新。

### P0-4 防漂移测试
- 新增 `test/host-consistency.test.ts`:遍历 `host.ts` 的 `hosts`,断言 (a) `template.ts` 生成的 WXML 覆盖每个宿主的全部 attributes/events,
  (b) `web.ts` 的 `tags` 含每个宿主类型。
- 新增 `types/index.d.ts` 与运行时导出一致性检查(可复用 `test/types.test.tsx`/`package.test.ts` 的思路):运行时新增的导出必须在类型里出现。
- shim 元数据:每个 shim 导出 `gaps`/`supported` 描述,由脚本生成 `docs/shims.md` 的表格(或至少加测试校验 `shimMap` 条目都出现在文档里)。

**验收**:`npm test`、`npm run typecheck` 全绿;`build:example`、`build:components`、`build:showcase` 产物与重构前 diff 一致(可对比文件树与 hash)。

## P1. 性能(核心目标)

> 原则:**先度量,后优化**;每项优化要有 Node 模拟基准数据,且必须保持 `test/static-islands-differential.test.ts` 与 Web 预览行为一致。
> 真机/开发者工具数据只有用户能采集,不要伪造或用 Node 数字代替。

### P1-1 建立可复现基线
- 复用 `scripts/benchmark-rendering.ts`、`src/metrics.ts`(`renderOptimization.metrics`)和 `weapp.static-islands.config.mjs`。
- 扩展场景:(a) 顶层状态变更触发大树重渲染;(b) 长列表中间插入/删除/重排;(c) 高频文本更新;(d) 动画 60 帧。
- 输出:每场景的 React 渲染耗时、serialize、diff、`setData` 路径数与字节数。结果写入 `docs/`(新文件,中文,标注环境)。

### P1-2 减少 `setData` 体积(针对 `diff.ts`)
- 针对长度变化/重排:评估对 children 列表做 keyed 对比,尽量只发送被新增/变化的条目;WXML 无 splice,
  所以以"新条目整体 + 受影响下标"为目标,并设阈值回退到整体替换。需验证微信对数组路径补丁的行为(参考 `docs/wx-api-verification.md`)。
- 去掉 append 检测的 O(n) `every`:在 serialize 阶段记录"仅追加"标志,或用 id 序列哈希。
- dirty 路径上缓存 `cls` 与不变字段,避免重复分配。
- 验收:P1-1 场景下 `setData` 字节/路径数下降且 diff 结果与优化前在语义上等价(新增差分测试)。

### P1-3 降低 React 层重渲染成本
- 评估在构建管线(rolldown)里可选接入 React Compiler(`babel-plugin-react-compiler`)对用户代码自动 memo,配置项形如 `reactCompiler: true`,默认关闭。
  先做可行性验证:与 `.weapp.*`/`.native.*` 扩展顺序、Flow 包硬错误策略、Expo 依赖是否冲突,以及 React 19.3.0 钉死版本兼容。
- 在 `primitives.ts` 对 `toMiniStyle` 结果做缓存(按 style 引用/浅比较),避免相同 style 重复转换(先用基准证明有收益)。

### P1-4 静态岛收尾(`docs/static-islands.md`)
- 继续保持默认关闭。完成开发者工具验证页(`weapp.static-islands.config.mjs`)的清单,把真机数据留给用户填写,在文档里留出记录模板。
- 在 P1-1 数据证明有收益之前,不要扩大支持范围(事件、列表项等)。

### P1-5 动画
- `animated.ts` 目前每帧一次 commit + `setData`。评估对 `Animated` 的 `useNativeDriver: true` 场景降级到 `wx.createAnimation` 或 CSS transition/keyframes
  (项目已有 `rn-weapp-spin` 关键帧的先例)。限定在 transform/opacity;需有回退到现有 JS 驱动的路径,并保持 Web 预览可用。

### P1-6 列表与 segment
- 复查 `lists.ts` 窗口化在滚动时的 `setData` 量;segment 更新是否会级联刷新父级;必要时合并同一轮的 segment `setData`。

## P2. 微信原生能力

### P2-1 `openType` 与点击授权(用户明确提到"点击登录")
- 在 `host.ts` 为 `button` 增加 attributes:`open-type`、`lang`、`session-from`、`send-message-title`、`app-parameter` 等,
  events:`getphonenumber`、`getuserinfo`、`chooseavatar`、`contact`、`launchapp`、`opensetting`、`error`(以官方文档为准,逐项核实基础库版本)。
  同步 `template.ts`(自动生成)和 `web.ts`(Web 预览中这些事件不触发,需给出明确的降级行为/提示)。
- RN 侧 API:新增 `react-native-weapp/wx` 子路径(更新 `package.json` `exports` 与 `types/`),提供:
  - `WeappButton`(props:`openType`、`onGetPhoneNumber`、`onChooseAvatar` 等;保持 RN 的 `onPress` 习惯)。
  - `login()`(包装 `wx.login`,返回 `code`)、`checkSession()`;**不要在客户端做 code→openid 的换取**,文档中说明必须走自己的服务端。
  - `getPhoneNumber` 事件返回的是加密/`code` 凭据,同样交给服务端解密或换取,文档中写明。
- 所有 `wx.*` 调用沿用 `typeof wx === 'undefined'` 守卫,保证 Node 测试与 Web 构建可运行(参考 `src/apis.ts`)。
- 测试:fake `wx` 下的单测 + 一个 `pipeline`/`shims-integration` 风格的集成用例(编译后用 `node:vm` 执行)。

### P2-2 分享、订阅消息、更新
- `useShareMessage()` / `useShareTimeline()` hook:在 `createPage`(`src/page.ts`)里挂 `onShareAppMessage`/`onShareTimeline`
  (注意:微信要求这些回调在页面定义时就存在才会显示分享菜单,需要按配置开关生成)。
- `requestSubscribeMessage`、`wx.requestPayment`、`getUpdateManager`(更新提示)封装;`wx.getLaunchOptionsSync`/场景值暴露。
- 云开发(`wx.cloud`)先只写调研结论到 `docs/`,不要实现。

### P2-3 原生组件逃生口
- 新增宿主类型或统一的 `WeappNative` 包装,让用户在不等待官方适配的情况下使用 `map`、`video`、`camera`、`canvas`、`web-view`、`live-player`。
  难点:WXML 静态,每个新类型都要进 `host.ts`;先选 `map`、`video`、`web-view` 三个最常用的,同层渲染和 `z-index` 限制写进文档。
- 同时评估开放"用户自定义小程序组件"(`usingComponents`)的可行性,限定为构建期声明、运行时按名引用。

## P3. 兼容更多 Expo / 小程序生态

按使用频率排序,每个 shim 一个文件放 `src/shims/`,在 `shimMap`(`index.ts`)登记,并补 `docs/shims.md` 与 README 表格的"已知差距":

1. `expo-clipboard`(`wx.setClipboardData/getClipboardData`)
2. `expo-location`(`wx.getLocation`/`onLocationChange`,需 `app.json` 的 `requiredPrivateInfos` 与 `permission`)
3. `expo-camera` / `expo-image-picker` 的相机路径(`wx.chooseMedia` 已覆盖一部分,先查 `expo-image-picker.ts` 现状)
4. `expo-av` / `expo-video`(`video` 宿主 + `wx.createInnerAudioContext`)
5. `expo-sharing`、`expo-web-browser`、`expo-media-library`、`expo-notifications`(订阅消息映射,差距要写清)
- 每个 shim 必须有 `test/shims.test.ts` 单测与(涉及构建行为时)`shims-integration.test.ts` 用例;不具备等价能力的接口要 fail closed(参考 `expo-secure-store`)。
- 引入 2–3 个真实开源 RN/Expo 应用的 import 面作为回归样本(参考 `test/fixtures/pawdays-surface` 与 `docs/pawdays-compatibility-report.md` 的做法)。
- 兼容缺口汇总由构建期"缺失导出"警告驱动(`shimMissingExports`),按频率排期。

## P4. pnpm monorepo(在 P0–P1 稳定后执行)

- **前置条件**:P0-3 完成;P1 的 renderer/host 内部契约不再大改,否则跨包改动成本高。
- 建议包结构(包名待用户确认):

  | 包 | 内容 |
  | --- | --- |
  | `@react-native-weapp/host-spec` | `host.ts` + `templateDepth`,runtime/web/template 共同依赖 |
  | `@react-native-weapp/runtime` | renderer、page、diff、segments、metrics |
  | `@react-native-weapp/components` | 组件、`apis`、`rn-extra`、列表、动画 |
  | `@react-native-weapp/shims` | 全部 shim(后续可再按包拆分独立发版) |
  | `@react-native-weapp/cli` | build、config、router 扫描、静态岛编译器 |
  | `@react-native-weapp/web` | 浏览器预览 |
  | `react-native-weapp` | 门面包,保持现有 `exports`/`bin`/`types` 不破坏用户 |

- 保留现有包名 `react-native-weapp` 作为聚合入口,避免破坏已有用户的 `import 'react-native'` 改写与 CLI 路径。
- 迁移步骤:先加 `pnpm-workspace.yaml` 与 workspace 引用,**在单仓内**验证边界;再迁移 CI(`.github/workflows/ci.yml`、`expo-integration.yml`
  目前用 `npm ci`/`--install-links`,要改成 pnpm 并保留"本地包拷贝安装"验证);最后再决定是否独立发布。
- 注意 `.gitignore` 里的 `.pnpm-store/` 已存在;`package.test.ts` 对发布产物的检查要随包结构调整。

## 执行顺序与注意事项

1. P0 → P1-1/P1-2 → P2-1(登录,用户感知最强)→ P1-3~P1-6 → P3 → P4;P2-2/P2-3 可与 P3 并行。
2. 每个任务单独可回滚;遇到需要真机/开发者工具验证的项,在 PR/文档里明确标注"未验证",不要宣称已验证。
3. 凡改 `host.ts`:同步 `web.ts`、`template.ts` 输出、`types/index.d.ts`、对应文档与测试。
4. 凡改 shim:同步 README 兼容表与 `docs/shims.md`。
5. 开放问题(需要用户决策,遇到时用提问而不是自行决定):monorepo 的包名/scope;是否接入 React Compiler;
   原生组件逃生口采用 `WeappNative` 通用包装还是逐个组件;云开发是否纳入范围。
