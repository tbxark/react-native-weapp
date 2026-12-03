# PawDays × react-native-weapp 兼容性报告

本文记录下列旧版本的基线。当前兼容范围见 [README](../README.md)，持续回归见 [PawDays 依赖面用例](../test/pawdays-surface.test.ts)。该用例覆盖提取的页面和依赖，完整 PawDays 应用的结果仍需单独验证。2026-12-03 的媒体适配已取消固定权限成功；样本将非等价的相册读权限查询放入独立错误边界，断言明确的不可用提示及路由仍可操作。该处理属于提取样本的适配，不证明原应用无需修改，也不证明真机授权可用。

- 日期：2026-12-01
- 被测应用：[PawDays](/Users/tbxark/Repos/jiuchongyuan/pawdays)（Expo SDK 58 / React Native 0.88.1 / React 19.3.0，commit `cbb146e`）
- 被测工具：[react-native-weapp](/Users/tbxark/Repos/tbxark/react-native-weapp) 0.1.0（commit `4490414`）
- 实验目录：`/Users/tbxark/Repos/jiuchongyuan/pawdays/.weapp-compat`（未修改 PawDays 业务源码）
- 运行环境：macOS Darwin 27.2.0，Node 26.13.1，微信开发者工具 36.6.0（CLI 服务端口未开启）

## 1. 结论摘要

**核心渲染层可用，Expo 平台层缺失。**

- `View`、`Text`、`Pressable`、`ScrollView`、`Image`、`TextInput`、`Switch`、`ActivityIndicator`、`StyleSheet`、静态图片和基础事件可以构建，并在模拟 `Page` 中执行。react-native-weapp 自带的 2 个测试全部通过。
- PawDays 的 **12 个实际页面路由，在未修改源码的情况下全部构建失败**（0/12）。失败原因不是单一组件，而是 Expo 模块、React Native 深层导入、缺失导出和模块解析策略共同造成。
- 使用一组临时 shim（约 30 个模块）后，真实 `Home` 页面可以完成构建并挂载渲染（675 个节点，首帧 `setData` 约 140 KB），分类 Chip 点击也能正确过滤模板。但这只是实验适配器，不是 react-native-weapp 的现有能力。
- 即使补齐所有构建 shim，**原版 16 层模板上限仍会让真实 `Home` 页面在运行时崩溃**。实测 `Home` 的最大节点深度为 **27**。
- 当前 react-native-weapp 的定位更接近“RN 核心组件渲染子集”，而不是“Expo 的第四个平台”。距 Expo 平台还缺：Expo Module 适配层、平台模块解析、路由、动画、布局测量、SVG/图标、列表虚拟化、字体、样式映射和包体积控制。

## 2. 测试方法

| 测试 | 方法 | 产物 |
|---|---|---|
| 原始 CLI 构建 | 每个路由单独生成 `weapp.config.mjs`，直接调用 `dist/cli.js` | `routes/*.log` |
| 模块矩阵 | 为每个依赖/业务模块生成最小页面，强制把导入用于渲染，构建后挂载 | `matrix2/*.log`、`matrix2/*.runtime.log` |
| 真实组件 | 用 shim 适配器构建 PawDays 的真实 UI 组件 | `dist-demo` |
| 真实页面 | 用 shim 适配器构建 `Home`、`Pets`，并在模拟 `Page` 中执行 | `dist-home`、`dist-pets` |
| 深度上限 | 复制 react-native-weapp 源码，将 `templateDepth` 改为 64 后重建 | `weapp-src/`、`dist-home` |
| 列表性能 | 200 项、2 列 `FlatList`，测量节点数与首次 `setData` 体积 | `probes/dist-probe-list` |
| 交互 | 对 `Home` 的 `Decor` 分类 Chip 派发 tap，比较过滤前后的模板数量 | `interact-home.mjs` |

模拟 `Page` 只实现了 `onLoad`、`setData`、`onWeappEvent`、`onUnload`，用于执行编译产物。**它不执行 WXML/WXSS，也不代表微信开发者工具或真机结果。** 微信开发者工具已安装，但 CLI 服务端口关闭，本轮无法完成真实开发者工具编译与截图验证。

## 3. 构建结果

### 3.1 全部页面路由（未修改源码）

| # | 路由 | 结果 | 首批失败模块 |
|---|---|---|---|
| 1 | `(tabs)/index` | ❌ | `@react-native-community/datetimepicker`、`react-native/Libraries/Utilities/codegenNativeComponent`、`TextInputState` |
| 2 | `(tabs)/pets` | ❌ | 同上 |
| 3 | `(tabs)/profile` | ❌ | datetimepicker、`react-native/Libraries/ReactNative/AppContainer` |
| 4 | `(tabs)/widgets` | ❌ | `TextInputState`、`AppContainer`、`codegenNativeComponent` |
| 5 | `+not-found` | ❌ | `AppContainer`、`TextInputState`、`codegenNativeComponent` |
| 6 | `onboarding` | ❌ | datetimepicker、`TextInputState`、`codegenNativeComponent` |
| 7 | `pet/[id]` | ❌ | datetimepicker、`AppContainer`、`TextInputState` |
| 8 | `pet/create` | ❌ | 同上 |
| 9 | `pet/photos` | ❌ | 同上 |
| 10 | `settings/image-api` | ❌ | `AppContainer`、`codegenNativeComponent` |
| 11 | `tutorial` | ❌ | `AppContainer`、`TextInputState`、`codegenNativeComponent` |
| 12 | `widget/[id]` | ❌ | 同上 |

共同点：

1. 所有页面都导入 `@/components/ui` barrel，barrel 又导出 `DateField`，于是 `@react-native-community/datetimepicker` 被带入每一个页面。该包源码含 Flow 注解，rolldown 直接解析时报 `Flow is not supported`。
2. `expo-router`、`react-native-screens`、`react-native-safe-area-context` 等依赖会导入 `react-native/Libraries/...` 深层路径。构建只把裸 `react-native` 别名到兼容层，深层路径仍然进入 React Native 源码，触发 Flow 解析错误。
3. `expo` 包的副作用入口（`expo/build/Expo.fx.js`）要求 `AppRegistry`、`NativeModules`、`LogBox` 等导出，而 react-native-weapp 未提供。

### 3.2 模块矩阵

“原始”指未做任何适配；`✅` 表示构建且挂载通过，`⚠️` 表示构建通过但运行时是 Web/no-op 实现，`❌` 表示构建失败。

| 模块 / 业务文件 | 原始构建 | 模拟运行 | 首个失败点 / 说明 |
|---|---|---|---|
| `react-native` 核心组件子集 | ✅ | ✅ | View/Text/Pressable/ScrollView/FlatList/Image/TextInput/Switch/ActivityIndicator |
| `react-native` 可选 API | ❌ | — | 缺 `Alert`、`Linking`、`Dimensions`、`AppState`、`Animated`、`useWindowDimensions`、`useColorScheme` |
| `zustand` | ✅ | ✅ | 纯 JS，可用 |
| `@react-native-async-storage/async-storage` | ⚠️ | ❌ | 解析到 Web 实现，运行时报 `window is not defined` |
| `react-native-safe-area-context` | ❌ | — | Flow：`codegenNativeComponent.js` |
| `react-native-gesture-handler` | ❌ | — | Flow：`PressabilityDebug.js` |
| `react-native-screens` | ❌ | — | Flow：`AppContainer.js` |
| `react-native-svg` | ❌ | — | 缺 `findNodeHandle`，随后进入 RN 深层源码 |
| `lucide-react-native` | ❌ | — | 经 `react-native-svg`，同上；补 `Easing` 和 SVG shim 后可构建，但图标无法真实绘制 |
| `expo-image` | ❌ | — | 缺 `Dimensions` |
| `expo-linear-gradient` | ❌ | — | 缺 `processColor` |
| `expo-localization` | ❌ | — | `expo` 副作用要求 `AppRegistry` |
| `expo-haptics` | ❌ | — | 同上 |
| `expo-font` | ❌ | — | 缺 `processColor` |
| `expo-asset` | ❌ | — | 缺 `AssetRegistry` |
| `expo-constants` | ❌ | — | 缺 `NativeModules` |
| `expo-secure-store` | ❌ | — | `expo` 副作用要求 `AppRegistry` |
| `expo-file-system` | ❌ | — | `expo-modules-core` 缺 `EventEmitter` |
| `expo-image-picker` | ❌ | — | `expo` 副作用要求 `AppRegistry` |
| `expo-image-manipulator` | ❌ | — | 同上 |
| `expo-router` | ❌ | — | Flow：`codegenNativeComponent.js` |
| `expo-status-bar` | ❌ | — | 缺 `Appearance` |
| `expo-splash-screen` | ⚠️ | ⚠️ | 构建通过；是 no-op/Web 路径，不能控制微信启动页 |
| `expo-system-ui` | ❌ | — | 缺 `processColor` |
| `expo-glass-effect` | ⚠️ | ⚠️ | 构建通过；返回 `false`，无实际玻璃效果 |
| `@react-native-community/datetimepicker` | ❌ | — | Flow 源码 |
| `@/hooks/use-app-theme` | ❌ | — | 缺 `useColorScheme` |
| `@/i18n` | ❌ | — | `expo-localization` → `expo` → 缺 `AppRegistry` |
| `@/services/storage` | ⚠️ | ⚠️ | 构建通过；调用 AsyncStorage 时运行时报 `window is not defined` |
| `@/stores/petStore` | ⚠️ | ⚠️ | 构建通过；persist 持久化依赖上面的 AsyncStorage |
| `@/components/ui/Primitives` | ❌ | — | 缺 `useColorScheme` |
| `@/components/ui/Screen` | ❌ | — | `react-native-safe-area-context` Flow |
| `@/components/ui/Photo` | ❌ | — | 缺 `useColorScheme` |
| `@/components/ui/PrimaryButton` | ❌ | — | 缺 `useColorScheme` |
| `@/components/brand` | ❌ | — | SVG：缺 `findNodeHandle` |
| `@/widgets/renderRN` | ❌ | — | `expo-linear-gradient`：缺 `processColor` |

可直接使用的纯 JS 依赖目前只有 `zustand`、`date-fns` 一类；所有涉及 Expo、SVG、Safe Area、AsyncStorage、原生控件的依赖都需要适配。

### 3.3 构建管线根因

| 根因 | 证据 | 影响 |
|---|---|---|
| `alias` 只匹配裸 `react-native` | `src/build.ts:57-63` | 依赖的 `react-native/Libraries/*` 深层导入无法重写，触发 Flow 解析 |
| 没有 Expo 平台适配层 | 矩阵中 15 个 `expo-*` 全部失败或 no-op | Expo 应用无法直接构建 |
| `mainFields: ['module', 'main']` | `src/build.ts:57` | 优先选择 Web 实现。AsyncStorage 因此打入 `window.localStorage`，运行时崩溃 |
| 扩展名不含 `.native.*` / `.ios.*` / `.web.*` | `src/build.ts:57` | 依赖的 `.native.js` 实现不会被选中；平台文件只能靠通用 fallback |
| 只定义 `process.env.NODE_ENV` | `src/build.ts:54` | `process.env.EXPO_PUBLIC_*` 原样保留，微信运行时 `process` 未定义，页面加载即 `ReferenceError` |
| RN 导出面过窄 | `src/index.ts` | 常见 API 在构建期就失败，见第 4 节 |
| `Platform.OS` 守卫不会阻止打包 | `src/services/widgetService.ts:70` 静态 `require('../../widgets/PawDaysWidget')` | `@expo/ui`、`expo-widgets` 等 iOS-only 代码被打入微信包 |
| 每个页面重复生成完整 WXML 模板 | `src/build.ts:41-45`、`src/template.ts` | 包体积随页面数线性增长，见 5.2 |

## 4. React Native API 缺口

### 4.1 缺失导出（构建期直接报错）

以下名称在 PawDays 或其依赖中被导入，但 react-native-weapp 的 `src/index.ts` 没有导出：

| API | PawDays 使用位置 | 微信侧建议实现 | 状态 |
|---|---|---|---|
| `useColorScheme` / `Appearance` | `use-app-theme.ts`（几乎所有 UI） | `wx.getAppBaseInfo().theme` + `wx.onThemeChange` | 缺失 |
| `Dimensions` / `useWindowDimensions` | 9 个页面/组件 | `wx.getWindowInfo()` + `wx.onWindowResize` | 缺失 |
| `Alert` | 19 处 | `wx.showModal` | 缺失 |
| `Animated` / `Easing` | 7 个文件、57 处 | CSS transition/keyframes 或逐帧 `setData` | 缺失 |
| `AppState` | `use-widget-sync.ts` | `wx.onAppShow` / `wx.onAppHide` | 缺失 |
| `Linking` | 1 处 | `wx.openURL`、`wx.navigateToMiniProgram`，能力受限 | 缺失 |
| `Image.resolveAssetSource` / `Image.getSize` | `constants/demo.ts` | 返回构建期静态资源路径 | 缺失 |
| `processColor` | expo-image / expo-linear-gradient / expo-font / expo-system-ui | 颜色字符串直接透传或解析 | 缺失 |
| `findNodeHandle` | react-native-svg | 返回内部节点 id | 缺失 |
| `AppRegistry`、`NativeModules`、`LogBox` | `expo/build/Expo.fx.js` | 最小 stub；Expo Module 需要真实适配 | 缺失 |
| `AssetRegistry` | expo-asset | 静态资源注册表 | 缺失 |
| `EventEmitter` | expo-modules-core | 最小事件发射器 | 缺失 |

未在 PawDays 中触发、但同类应用常见、建议一并补齐的导出：`PixelRatio`、`Platform.Version`、`NativeEventEmitter`、`BackHandler`、`Keyboard`、`AccessibilityInfo`、`Share`、`Vibration`、`UIManager`、`requireNativeComponent`、`unstable_batchedUpdates`、`useAnimatedValue`。

### 4.2 组件与属性覆盖

| API | 已支持 | PawDays 实际使用但被忽略/不完整的能力 | 影响 |
|---|---|---|---|
| `View` | style、testID、nativeID | `onLayout`、`pointerEvents`、`hitSlop`、`accessibilityLabel`、`accessibilityRole`、`accessibilityState`、`accessibilityElementsHidden`、`aria-*` | Sheet、SegmentedControl 依赖 `onLayout`；覆盖层点击穿透无法控制；无障碍信息全部丢失 |
| `Text` | style、`numberOfLines`、`onPress`、`onLongPress`、`selectable` | `ellipsizeMode`、`allowFontScaling`、`adjustsFontSizeToFit`、`textShadow*` 正确映射 | 截断方式、字体缩放、文字阴影不一致 |
| `Pressable` | tap、longpress、touchstart/end、pressed state | `hitSlop`、`delayLongPress`、`android_ripple`、`onHoverIn/Out` | 小按钮热区不足；Android 水波纹不可用 |
| `ScrollView` | 横/纵滚动、`scrollTo`、`scrollToEnd`、下拉刷新、`onScroll`、`onEndReached` | `showsVerticalScrollIndicator`、`keyboardShouldPersistTaps`、`keyboardDismissMode`、`automaticallyAdjustKeyboardInsets`、`onContentSizeChange`、`onMomentumScrollEnd`、`pagingEnabled`、`snapToInterval`、`stickyHeaderIndices` | 键盘与滚动交互不符合 RN 语义 |
| `Image` | uri、静态导入、cover/contain/stretch/center、load/error | `resizeMode="repeat"` 被映射成 `aspectFill`；`tintColor` 原样输出为无效 CSS；`defaultSource`、`fadeDuration` 缺失 | 平铺背景、图标着色失效 |
| `TextInput` | 受控/非受控、焦点、confirm、keyboard height | `selection`、`onSelectionChange`、`autoCapitalize`、`autoCorrect`、`selectionColor`、`cursorColor`、`textContentType`、`keyboardType` 的 email/url 等 | 表单体验和自动填充有差异 |
| `Switch` | value、disabled、change | `trackColor.false`、`thumbColor`、`ios_backgroundColor` | 关闭态颜色不可控 |
| `FlatList` / `SectionList` | 数据、分组、头尾、空态、分隔线、多列 | `initialNumToRender`、`windowSize`、`getItemLayout`、`removeClippedSubviews`、`onViewableItemsChanged` | 全量渲染，见 5.8 |
| `Modal` | 页内遮罩、visible | `animationType`、`statusBarTranslucent`、原生弹层层级、`onRequestClose` 绑定返回键 | 弹窗动画和层级不同 |
| `SafeAreaView` | 底部 `env(safe-area-inset-bottom)` | `edges`、top/left/right、`useSafeAreaInsets` | 与 `react-native-safe-area-context` API 不兼容 |
| `KeyboardAvoidingView` | `wx.onKeyboardHeightChange` | PawDays 在非 iOS 平台传 `behavior={undefined}`，因此微信端不启用 | 表单可能被键盘遮挡 |
| `StatusBar` | 导航栏颜色 | 与 `expo-status-bar` 是两套 API | 页面无法直接使用 expo 版本 |
| `StyleSheet` | create/flatten/compose、flex、尺寸、transform | shadow、textShadow、elevation、borderCurve、filter、tintColor、颜色处理 | 见 5.4，部分属性静默产出无效 CSS |

### 4.3 事件

| 能力 | 当前实现 | 差异 |
|---|---|---|
| `onPress` / `onLongPress` | WXML `bindtap` / `bindlongpress` | `bindtap` 会向上冒泡。嵌套 `Pressable` 时，父级 `onPress` 也可能触发；RN 的 responder 只会让一个响应者处理 |
| `onPressIn` / `onPressOut` | `touchstart` / `touchend` / `touchcancel` | 没有 responder 竞争、移出取消、按压保留等语义 |
| 手势 / Gesture Handler | 无 | 不支持 Pan/Pinch/拖拽/长按拖拽等 |
| `onLayout` | 无 | 依赖测量的组件无法工作 |
| `measure` / `measureInWindow` | 无 | ref 指向内部节点，不能测量 |
| 滚动节流 | `scrollEventThrottle` 被忽略 | 高频 `setData` 风险 |

## 5. 实测问题与证据

### 5.1 16 层模板上限：真实页面需要 27 层

`src/host.ts` 固定 `templateDepth = 16`，序列化超过 16 层时抛错：

```text
react-native-weapp supports up to 16 levels of rendered nodes
```

用 20 层嵌套 `View` 的最小页面可以稳定复现。把渲染器复制一份并将上限改为 64 后，真实 `Home` 页面挂载成功，实测：

```text
MOUNT_OK dist-home
nodes=675 maxDepth=27 patches=1 firstPatchBytes=140188
types={"view":566,"scroll-view":2,"image":11,"text":48,"#text":48}
```

把 SVG/图标 stub 成 `null` 以排除图标子树后，`maxDepth` 仍为 27（538 节点、首帧 119 KB）。因此 **27 是 Home 的独立下限，不是图标带来的偶然深度**。原版 16 层上限意味着：即使所有构建问题都解决，Home 仍会在运行时崩溃。

### 5.2 每个页面重复生成 WXML，包体积风险高

`build.js` 为每个页面写入同一份 `pageTemplate()`：

| 模板深度 | 单页 WXML 大小 |
|---|---|
| 16（当前默认） | 72,717 bytes |
| 64（实验副本） | 291,933 bytes |

实测两个页面生成的 WXML 完全相同（`diff` 无差异），每个页面各存一份。按每层约 4.6 KB 估算：

- 深度 27：单页约 123 KB。
- 12 个页面：约 1.5 MB WXML。
- 再加上 JS chunk、图片和 app 配置，主包 2 MB 上限会非常紧张。

微信官方限制：主包/单个分包 ≤ 2 MB，整包 ≤ 30 MB；`setData` 单次硬上限 1 MB，体验评分建议 ≤ 256 KB、≤ 20 次/秒。WXML 支持 `import` 共享模板文件，因此模板可以只生成一次，由所有页面 `<import src="/templates/node.wxml"/>` 复用。这是当前最值得优先修复的包体积问题。

### 5.3 AsyncStorage 被解析成 Web 实现

`@react-native-async-storage/async-storage` 的原始构建“通过”了，但产物中打入了：

```text
window.localStorage.getItem(...)
window.localStorage.setItem(...)
```

运行时直接报错：

```text
error:window is not defined
```

根因是 `mainFields: ['module', 'main']` 选择了 Web 入口，且扩展名列表没有 `.native.*`。zustand persist 通过 `appStorage` 调用 AsyncStorage，因此 PawDays 的所有持久化 store 在微信端都会失败。需要：

1. 构建时优先选择 `react-native` 字段和 `.native.js`/`.weapp.js`；
2. 提供 `@react-native-async-storage/async-storage` 的微信实现（`wx.getStorageSync` / `wx.setStorageSync`）。

### 5.4 样式映射静默产出无效 CSS

对包含 shadow、textShadow、elevation、borderCurve、tintColor 的样式，编译后的节点 style 为：

```text
shadow-color:#1B3B52;
shadow-opacity:0.1px;
shadow-radius:20px;
shadow-offset:[object Object];
elevation:6px;
font-family:Fredoka_700Bold;
border-curve:continuous;
...
text-shadow-offset:[object Object];
...
tint-color:#f00
```

问题：

- `shadowOffset` / `textShadowOffset` 是对象，被字符串化为 `[object Object]`。
- `shadowOpacity` 不在 unitless 集合中，被错误加上 `px`。
- RN 的 `shadow*` + `elevation` 应合并成 CSS `box-shadow`。
- `textShadow*` 应合并成 CSS `text-shadow`。
- `borderCurve`、`tint-color` 不是有效 WXSS，静默忽略。
- `filter` 数组、颜色对象（`processColor`）、`PlatformColor` 也没有处理。

由于构建不报错，这类问题会以“看起来能跑、视觉不对”的形式出现，排查成本高。PawDays 的 `softShadow` / `cardShadow` / `floatingShadow` 覆盖大量卡片，影响明显。

### 5.5 Animated 缺失导致组件视觉失效

PawDays 的 `Chip`、`PressableScale`、`SegmentedControl`、`Sheet`、`Toast`、`onboarding` 都依赖 `Animated`。临时 shim 中 `Animated.Value` 返回对象后，节点样式变成：

```text
transform:scale([object Object])
color:[object Object]
```

即使补一个“能构建”的 `Animated` 空壳，动画和颜色插值也不会工作。`SegmentedControl` 还因为缺少 `onLayout`，`trackWidth` 永远为 0，选中的滑块完全不渲染。

### 5.6 `onLayout`、`pointerEvents`、`hitSlop`、无障碍属性被丢弃

`View` 只把 `children`、`style`、`testID/nativeID` 传给宿主节点。以下属性不会进入 `setData`，也不会进入 WXML：

- `onLayout`
- `pointerEvents`
- `hitSlop`
- `accessibilityLabel` / `accessibilityRole` / `accessibilityState` / `accessibilityElementsHidden`
- `aria-*`

PawDays 的 `Sheet`、`SegmentedControl` 依赖 `onLayout`；大量图标按钮依赖 `accessibilityLabel`；`PressableScale` 依赖 `hitSlop`。这不仅是“少一个属性”，而是会让真实交互组件失效。

建议：

- 为每个宿主节点分配稳定 id（例如 `id="n{{node.id}}"`），用 `wx.createSelectorQuery().boundingClientRect()` 实现 `onLayout` / `measure` / `measureInWindow`。
- `accessibilityLabel` → `aria-label`，`accessibilityRole` → `aria-role`，`accessibilityState` → `aria-disabled` / `aria-selected` 等（需按微信支持的属性名验证）。
- `pointerEvents` → WXSS `pointer-events` 或包裹层；`hitSlop` 可通过扩大节点 padding 或额外透明节点实现。

### 5.7 Image `resizeMode="repeat"` 被错误映射

`imageModes` 只包含 cover/contain/stretch/center，`repeat` 落入 `?? 'aspectFill'`：

```text
resizeMode="repeat" → mode: "aspectFill"
```

微信 `image` 组件没有原生 repeat 模式，需要用 `background-image` / `background-repeat` 或平铺多个 `image` 实现，至少不应静默变成等比填充。

### 5.8 FlatList 没有虚拟化

200 项、2 列、`initialNumToRender={5}` 的 `FlatList`：

```text
nodes=1101 maxDepth=4 patches=1 firstPatchBytes=178201
types={"scroll-view":1,"view":300,"text":400,"#text":400}
```

- 200 项全部渲染，`initialNumToRender` / `windowSize` 被忽略。
- 首次 `setData` 178 KB，已超过微信体验评分建议的 256 KB 的 69%；更复杂的卡片（图片、徽章、多行文本）会更大。
- `setData` 每次仍遍历整棵树；子节点顺序变化会替换整段子列表。

PawDays 的照片墙、模板列表、已保存小组件列表都会受影响。建议接入微信 `recycle-view` 或自行实现窗口化，并支持 `getItemLayout`。

### 5.9 `process.env` 未被定义

Home 构建产物保留了：

```text
process.env.EXPO_PUBLIC_IMAGE_BASE_URL
```

在模拟运行中直接报：

```text
ReferenceError: process is not defined
```

微信运行时没有 `process`。构建必须：

- 注入 `process.env` 的 `define`（尤其是 `EXPO_PUBLIC_*`）；
- 或提供页面级 polyfill；
- 至少不能让未替换的 `process.env.*` 进入产物。

### 5.10 静态资源与多页面共享 chunk 是当前亮点

正向结果：

- 直接导入的 PNG/JPG 会按内容哈希复制到 `assets/`，页面中拿到 `/assets/<hash>-<name>.png`，可在模拟运行中读取。
- 多页面构建会生成共享 chunk（例如 148 KB 的 `chunks/page-*.js`），不会为每个页面重复打包 React/reconciler。
- `@/` tsconfig 路径别名在实测中可直接解析，无需额外配置。

## 6. Expo 层与导航

### 6.1 Expo Module 适配现状

PawDays 使用 15 个 Expo 模块。当前没有任何一个由 react-native-weapp 提供微信实现；少数“构建通过”的模块是 Web/no-op 路径。

| Expo 模块 | PawDays 用途 | 微信候选能力 | 建议状态 |
|---|---|---|---|
| `expo-router` | 14 个路由、Stack/Tabs、`router.push/replace/back` | 页面栈 / `wx.navigateTo` / `switchTab` | Rewrite Required |
| `expo-localization` | 语言检测 | `wx.getAppBaseInfo().language` | Shim Required |
| `expo-haptics` | 按压/成功反馈 | `wx.vibrateShort` / `wx.vibrateLong` | Shim Required |
| `expo-image` | 照片、头像、空态图 | `image` + 缓存策略 | Shim Required（语义子集） |
| `expo-linear-gradient` | 保存条、品牌卡、widget 预览 | WXSS `linear-gradient` | Shim Required |
| `expo-font` | Fredoka / Nunito | `wx.loadFontFace` + 本地/远程字体 | Shim Required |
| `expo-asset` | 演示图片 | 构建期静态资源映射 | Shim Required |
| `expo-image-picker` | 选宠物照片 | `wx.chooseMedia` | Shim Required |
| `expo-image-manipulator` | 裁剪/缩放/网格切图 | Canvas / OffscreenCanvas | Rewrite Required |
| `expo-file-system` | 照片与 pose 文件 | `wx.getFileSystemManager()` + `USER_DATA_PATH` | Rewrite Required（路径语义不同） |
| `expo-secure-store` | 图片 API Key | 微信 Storage 不具备等价安全性 | Unsupported（需提示用户） |
| `expo-constants` | 构建信息 | `wx.getAccountInfoSync()` / manifest | Partial |
| `expo-status-bar` | 深色/浅色状态栏 | `wx.setNavigationBarColor` | Shim Required |
| `expo-splash-screen` | 启动页控制 | 小程序启动页不可控 | Unsupported（no-op） |
| `expo-widgets` / `@expo/ui` | iOS 桌面小组件 | 无对应能力 | Unsupported（必须从微信构建中排除） |

特别注意：`src/services/widgetService.ts` 里有静态 `require('../../widgets/PawDaysWidget')`，`widgets/PawDaysWidget.tsx` 又导入 `@expo/ui` 和 `expo-widgets`。即使调用被 `Platform.OS !== 'ios'` 守卫，静态 require 仍会把整棵 iOS Widget 依赖树打进微信包。平台守卫不能替代构建期排除。

### 6.2 导航

PawDays 的路由使用量：

| API | 次数 |
|---|---|
| `Stack` | 38 |
| `router.push` | 23 |
| `useRouter` | 16 |
| `router.replace` | 11 |
| `useLocalSearchParams` | 8 |
| `Tabs` | 8 |
| `router.back` | 5 |
| `router.canGoBack` | 3 |
| `Redirect` | 2 |

当前 `weapp.config.mjs` 只有手写 `pages` 映射，没有：

- Expo Router 文件路由扫描与页面生成；
- 动态路由 `[id]` 的页面参数传递；
- Tabs / Stack / Layout 适配；
- `router` API 与页面栈的映射；
- 深链、返回行为、页面生命周期。

可选方案：

1. **编译期生成微信原生页面**：扫描 `src/app`，把静态路由生成到 `app.json`；动态路由统一落到一个详情页 + query；`router.push` 映射到 `wx.navigateTo`。适合 PawDays 的 12 个页面。
2. **单页面 React 路由**：在一个微信页面中运行 React Navigation/Expo Router 的内存路由。改动小，但首屏、返回键、分享路径、包体积都不理想。
3. **混合**：主导航用微信页面栈，弹层/编辑流程用页面内路由。

建议先做方案 1 的静态路由子集，动态路由和 Tabs 作为第二阶段。

## 7. react-native-weapp 的主要不足（按优先级）

### P0：不解决就无法承接真实 Expo 应用

1. **缺少 Expo 平台适配层**：`expo-*` 模块需要统一的构建期 alias + 微信实现 + 条件导出。当前连 `expo` 包的副作用都会让构建失败。
2. **RN 导出面过窄**：至少补齐 `useColorScheme`/`Appearance`、`Dimensions`/`useWindowDimensions`、`Alert`、`Animated`/`Easing`、`AppState`、`Linking`、`Image.resolveAssetSource`、`processColor`、`findNodeHandle`、`AppRegistry`/`NativeModules`/`LogBox`/`AssetRegistry`/`EventEmitter`。
3. **模块解析策略错误**：`mainFields` 应包含 `react-native`，扩展名应包含 `.native.*` 等平台实现（`.weapp.*` 已有）；否则会静默打入 Web 实现（AsyncStorage 已实测崩溃）。
4. **16 层模板上限**：真实 Home 需要 27 层。建议默认提高到 32 或做成可配置，并为超限提供开发期警告。
5. **样式映射质量**：shadow/elevation/textShadow/borderCurve/tintColor/filter 需要正确映射或显式告警；unitless 列表要补全。
6. **`onLayout` / `measure` / `pointerEvents` / `hitSlop` / 无障碍**：缺失会让真实组件和交互失效。
7. **图标与 SVG**：PawDays 有 46 个文件使用 `lucide-react-native`/`react-native-svg`。需要至少一种策略：图标字体、SVG 转图片、Canvas 绘制，或提供 `<Icon>` 适配层。
8. **静态 `require` 的平台排除**：iOS-only 文件（`expo-widgets`、`@expo/ui`、`*.ios.tsx`）必须能从微信构建中排除，不能只靠 `Platform.OS` 守卫。

### P1：决定真实应用可用性

9. **Expo Router / 导航适配**：页面生成、动态路由、Tabs、返回行为。
10. **列表虚拟化**：FlatList/SectionList 全量渲染，200 项即 1,101 节点、178 KB 首帧。
11. **Animated**：CSS 过渡 + JS 驱动子集；至少支持 `Animated.Value` 的 opacity/transform/color 插值。
12. **字体**：`wx.loadFontFace` + `expo-font` shim；否则 Fredoka/Nunito 品牌字体全部回退。
13. **Expo 常用模块**：localization、haptics、image、linear-gradient、image-picker、file-system、secure-store（明确不支持）、constants、status-bar。
14. **Safe Area Context**：`edges`、`useSafeAreaInsets`、`SafeAreaProvider` 与 `wx.getWindowInfo().safeArea` 的映射。
15. **构建配置能力**：`alias`、`define`、`plugins`、`env`、watch/HMR、source map、分包配置。
16. **事件语义**：嵌套 Pressable 的冒泡、responder、手势；至少把 Pressable 改为 `catchtap` 并验证嵌套行为。
17. **WXML 模板共享**：每个页面 72 KB（深度 16）的重复模板，应改为共享 `templates/node.wxml` + `import`。

### P2：完善与工程质量

18. **`Platform.select` 的 `native` fallback**、`Platform.Version`、`.ios/.android/.web` 平台文件解析。
19. **`__DEV__`、`process.env` polyfill**：构建期注入或运行时兜底。
20. **`Image` 的 repeat/tintColor/defaultSource/fadeDuration**。
21. **`TextInput` 的 selection/autoCapitalize/autoCorrect/selectionColor**。
22. **`Modal` 的动画、返回键、原生层级**。
23. **可访问性属性映射**（`aria-*`）。
24. **错误处理**：渲染错误边界、开发期错误浮层、日志上报。
25. **类型定义**：补齐 PawDays 实际使用的 RN 类型；支持 `Platform.OS = 'weapp'` 的 TypeScript 扩展。
26. **真实项目回归测试**：把 PawDays 作为 integration fixture，CI 中构建全部路由并挂载；加入深度、首帧 patch 大小、包体积预算。
27. **微信开发者工具集成**：CLI 编译、预览、截图像素对比。
28. **文档准确性**：README 的组件表应明确“已实现子集”和“已知差异”，避免用户误以为样式/属性完整兼容。

## 8. 建议路线图

| 阶段 | 目标 | 验收标准 | 规模 |
|---|---|---|---|
| Phase 0 基础设施 | 修构建管线：`mainFields`、扩展名、`define`、alias 配置、共享 WXML、深度 32 | 无 shim 构建任意 RN-only 页面；产物中无 `window`/`process` 引用；12 页 WXML 只保留一份 | M |
| Phase 1 RN API 补齐 | 导出缺失 API + 微信实现（Alert/Theme/Dimensions/AppState/Linking/Image.resolveAssetSource） | PawDays 的 theme/i18n/UI 组件可无 shim 构建 | M |
| Phase 2 视觉与交互 | style 映射、onLayout/measure、accessibility、pointerEvents/hitSlop、事件冒泡 | Home 在 16→32 层下挂载成功；SegmentedControl、Sheet、PressableScale 行为正确 | L |
| Phase 3 Expo 与导航 | Expo Module 适配层、Expo Router 页面生成、Store/Storage、字体、图片/渐变、SVG/图标 | PawDays 12 路由全部构建；Home/Pets 在开发者工具中可交互 | L |
| Phase 4 性能与发布 | 列表虚拟化、setData 预算、分包、CI/截图回归 | 主包 < 2 MB；首帧 setData < 256 KB；开发者工具预览通过 | L |

建议把 PawDays 固定为 `examples/pawdays` 或独立 fixture，用以下指标做回归门禁：

1. `12/12` 路由构建成功。
2. Home 挂载无异常，`maxDepth ≤ 32`。
3. Home 首帧 `setData` < 256 KB。
4. 200 项 `FlatList` 节点数 < 300（虚拟化后）。
5. 产物扫描：无 `window`、`process.env`、`@expo/ui`、`expo-widgets`。
6. 微信开发者工具 preview 成功。

## 9. 已验证的正面能力

- React 19.3.0 + `react-reconciler` 0.34.0 对齐，真实 PawDays 组件可以在实验适配器下渲染。
- 实测渲染通过的真实组件：`Screen`、`SectionHeader`、`FieldLabel`、`SoftBadge`、`Avatar`、`TextField`、`SegmentedControl`、`Chip`、`PrimaryButton`、`EmptyState`。
- 事件链路可用：点击 Home 的 `Decor` 分类 Chip 后，模板从 10 个过滤到 2 个。
- `zustand`、`date-fns` 等纯 JS 依赖直接可用。
- 静态图片导入、`assets/` 哈希复制、多页面共享 chunk、tsconfig `@/` 路径别名均正常。
- 生成的工程结构清晰，自带测试会执行编译后的页面代码，是很好的集成测试基础。

## 10. 验证边界

- 本轮未在微信开发者工具中真实编译/预览：CLI 服务端口关闭，需在 IDE 设置中开启，或由用户手动导入 `dist-weapp` 验证。
- 模拟 `Page` 只验证 JS 树和 `setData` 路径，不验证 WXML/WXSS 渲染。`gap`、`env(safe-area-inset-bottom)`、`position: fixed`、`border-radius` 裁剪、文本 `-webkit-line-clamp` 等仍需开发者工具/真机确认。
- 深度 64 的实验使用复制版渲染器，不是上游默认行为；27 层是真实 Home 的测量值，但页面中的 SVG/图标在实验中为 stub，实际图标方案可能改变深度。
- 未测试 Skyline 渲染引擎；WebView 与 Skyline 在 `gap`、`filter`、阴影等样式上的支持不同。
- 未验证真机字体加载、图片选择、文件系统、键盘和返回键行为。

## 附录 A：复现命令

```bash
# 1. 原始构建（任意路由）
cd /Users/tbxark/Repos/jiuchongyuan/pawdays
node /Users/tbxark/Repos/tbxark/react-native-weapp/dist/cli.js \
  .weapp-compat/weapp.config.mjs

# 2. 模块矩阵
cd .weapp-compat
node bisect/run.mjs widgetcard ./bisect/widgetcard.tsx

# 3. 真实 Home（实验适配器 + 深度 64）
WEAPP_SRC=$PWD/weapp-src WEAPP_SHIM_VARIANT=rn-shim-depth64.js node build-home.mjs
node inspect-page.mjs dist-home

# 4. 分类 Chip 交互
node interact-home.mjs

# 5. 200 项列表
cd .weapp-compat
node inspect-page.mjs probes/dist-probe-list
```

## 附录 B：关键源码位置

| 问题 | 位置 |
|---|---|
| 模板深度 | `src/host.ts:1` |
| 序列化与深度检查 | `src/renderer.ts:13-28` |
| 首帧/增量 `setData` | `src/page.ts:11-40` |
| 每页重复模板 | `src/build.ts:41-45`、`src/template.ts:7-25` |
| `react-native` alias | `src/build.ts:57-63` |
| `mainFields` / 扩展名 | `src/build.ts:57` |
| 缺失导出 | `src/index.ts:1-23` |
| 样式转换 | `src/styles.ts:1-50` |
| View/Pressable 属性裁剪 | `src/primitives.ts:15-49` |
| Image 模式 | `src/primitives.ts:90-111` |
| ScrollView props | `src/primitives.ts:56-88` |
| 列表全量渲染 | `src/lists.ts:19-41` |
| SafeAreaView 仅底部 | `src/platform-components.ts:37-39` |
| `bind` 事件冒泡 | `src/template.ts:15` |
| 宿主节点 id 仅来自 testID | `src/template.ts:15` |

## 参考

- [微信小程序分包加载（主包/分包 2 MB、整包 30 MB）](https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages.html)
- [合理使用 setData（1 MB 硬上限、256 KB 建议、20 次/秒）](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips/runtime_setData.html)
- [小程序体验评分：setData 数据大小](https://developers.weixin.qq.com/miniprogram/dev/framework/audits/performance.html)
- [WXML 引用：import / include / template](https://developers.weixin.qq.com/miniprogram/dev/reference/wxml/import.html)
- [Skyline WXSS：gap 支持与差异](https://developers.weixin.qq.com/miniprogram/dev/framework/runtime/skyline/wxss.html)
