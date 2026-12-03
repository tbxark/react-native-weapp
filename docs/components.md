# 组件兼容范围

## 页面布局语义

页面根节点包裹在 `.rnw-root`（`height:100%; display:flex; flex-direction:column; overflow:hidden`）中：页面本身不可滚动，与 RN 一致——可滚动内容必须放在 `ScrollView`/`FlatList` 内（内部滚动），`position:absolute; bottom` 元素相对视口定位。该行为已在微信开发者工具中验证（详见 [`wx-api-verification.md`](wx-api-verification.md)）。

宿主默认样式与 RN 对齐：页面默认使用 14px 系统字体，`view`、`text`、输入控件等宿主元素使用 `box-sizing: border-box`，表单控件继承页面字体。`pointerEvents` 支持 `auto`、`none`、`box-none` 和 `box-only`；`box-none` 的容器本身不接收触摸、其子节点仍可点击，`box-only` 相反。覆盖层和底部弹层应使用 `pointerEvents="box-none"`，避免透明容器吞掉底层点击。

## 组件与 API

| React Native 组件 | 微信端行为 |
| --- | --- |
| `View`、`Text` | 原生 `view`、`text`，支持样式、测试 ID、嵌套文本及文本按压。 |
| `Image`、`ImageBackground` | 原生 `image`。支持 `{ uri }`、静态图片导入和 `require()`、`cover`、`contain`、`stretch`、`center` 及加载事件。缩放模式可在属性或样式中设置，属性优先；`repeat`、`none` 等不支持的模式回退到 `cover`。静态资源按内容哈希复制到 `assets/`，布局可通过 `style` 指定尺寸。 |
| `TextInput` | 原生 `input`、`textarea`，支持受控与非受控值、输入和提交事件、焦点、只读及常用键盘配置；`blurOnSubmit={false}` 或 `submitBehavior="submit"` 映射为 `confirm-hold`，多行输入关闭微信默认内边距，内边距完全由 `style` 决定。输入法候选、光标和选择范围仍需平台验证。 |
| `Button`、`Switch`、`ActivityIndicator`、`ProgressBarAndroid` | 原生按钮、开关、进度条及 WXSS 加载动画。 |
| `Pressable` 和四种 `Touchable` | 点击、长按、按压状态、禁用及透明度或背景反馈。Android 水波纹映射为背景高亮。 |
| `ScrollView`、`RefreshControl` | 原生横向或纵向滚动、偏移回调、`scrollTo`、`scrollToEnd` 和纵向下拉刷新。请求偏移与当前输出值相同时（包括初始值），发送值会错开 0.01 以产生数据差异；实际位置可能有微小误差，设备对小数偏移的处理尚需验证。同一轮的多个独立提交会合并，若最终值与上次页面数据相同仍可能没有补丁。 |
| `FlatList`、`SectionList`、`VirtualizedList`、`VirtualizedSectionList` | 数据项、分组、表头表尾、空状态、分隔线和多列通过 `ScrollView` 组合。列表按滚动位置窗口化渲染，用上下占位视图维持估算内容尺寸；支持批量渲染、横向列表、`getItemLayout`、末端回调、可见项回调和 `scrollToIndex` 等引用方法。`inverted` 暂不支持。 |
| `Modal`、`DrawerLayoutAndroid` | 页内遮罩弹层及可通过引用打开和关闭的抽屉。系统返回键、原生弹窗层级和抽屉滑动手势待适配。 |
| `SafeAreaView`、`KeyboardAvoidingView` | 底部安全区 CSS 和键盘高度事件适配。 |
| `InputAccessoryView`、`StatusBar` | 输入工具栏显示为页内区域。状态栏颜色传给微信导航栏接口。 |
| `Dimensions`、`useWindowDimensions`、`PixelRatio` | 读取窗口、屏幕和像素比。微信与 Web 预览均监听窗口 resize，`fontScale` 固定为 1。 |
| `Alert`、`Keyboard`、`Appearance`、`useColorScheme` | 映射微信模态框、键盘高度、深浅色主题及对应监听；多按钮 Alert 使用 ActionSheet 并在提示文案中显示标题和说明。 |
| `Vibration`、`ToastAndroid` | 映射震动及无图标提示。 |
| `AppState` | `currentState` 在微信随应用前后台生命周期更新，无需预先订阅。Web 预览根据标签页可见性更新。支持 `active`、`background` 和 `change` 事件。 |
| `Animated`、`Easing`、`useAnimatedValue` | JS 驱动的数值、插值、派生值、timing/spring/decay、组合动画和动画样式组件。 |
| `Linking`、`Share` | `Linking.getInitialURL` 返回冷启动的微信页面路径及查询参数，`url` 监听在 `wx.onAppShow` 提供入口路径时收到同样格式的值。`Linking.openURL` 返回不支持错误。`Share.share` 会尝试将分享内容复制到剪贴板并提示。 |
| `Image` 静态方法 | 支持 `resolveAssetSource`、`getSize`、`getSizeWithHeaders`、`prefetch`、`queryCache`；尺寸读取使用 `wx.getImageInfo`，支持 Promise 或回调。`getSizeWithHeaders` 的 headers 参数会被忽略，不能传递请求头。 |
| `processColor`、`PlatformColor` | `processColor` 将 hex、rgb(a)、transparent 和少量CSS命名色转为 ARGB 数字；无法识别时返回 `undefined`。`PlatformColor` 是占位对象，对应样式值会被丢弃而不是输出 `[object Object]`。 |
| `AppRegistry`、`BackHandler`、`InteractionManager`、`LayoutAnimation`、`PermissionsAndroid`、`ActionSheetIOS` 等 | 提供 RN 形状的空操作、Promise 或状态实现，便于跨平台代码构建；不改变小程序系统行为。`NativeEventEmitter`、`DeviceEventEmitter` 提供进程内事件。 |

另外，构建可解析 RN 0.88 的 `experimental_LayoutConformance`、`unstable_NativeView`、`unstable_NativeText`、`unstable_VirtualView`、`unstable_VirtualColumn` 和 `unstable_VirtualRow`，以普通布局或全量渲染承载内容。`StyleSheet` 支持 `create`、`flatten`、`compose`、`absoluteFillObject`、基础 Flexbox、尺寸、transform、matrix 和 `transformOrigin`。阴影、`elevation`、`boxShadow`、文字阴影、`fontVariant`、渐变、滤镜、gap、`outline*`、混合模式和逻辑方向属性会转换为 CSS；`elevation` 是近似阴影，逻辑属性按 LTR 映射为 left/right。`Platform.OS` 为 `weapp`，`Platform.Version` 来自微信基础库版本，`select` 依次优先 `weapp`、`native`、`default`。

构建按 `.weapp.*`、`.native.*`、普通扩展名的顺序解析模块。`react-native/Libraries/...` 和 `react-native/src/...` 深导入不会加载 RN 的 Flow 源码：常用内部模块（如 `codegenNativeComponent`、`TextInputState`、`AppContainer`、`PressabilityDebug`、`Platform` 等）显式映射到兼容实现，未知深路径替换为调用时抛错的空实现，并在构建输出一行警告。使用了尚未提供的 `react-native` 顶层导出时构建仍会完成，输出一行缺失导出摘要；缺失绑定在运行时为 `undefined`。深层树按 16 层为边界拆成由 `virtualHost` 自定义组件递归渲染的分段，因此不再限制宿主节点层数；该组件需要基础库 2.11.2 或更高版本。位于分段边界的 `Text` 不能把自定义组件放进 `text`，其更深子孙会合并成纯文本。模板节点定义只生成一次到 `templates/node.wxml`，各页面和分段组件通过 `<import>` 共享。页面首次提交节点树，后续通过 `setData` 更新变化字段，子节点成员或顺序变化时替换对应子列表。同一轮内的多次提交（例如一次选择器查询回调里多个 `onLayout` 各自触发的更新）合并为一次 `setData`：事件分发结束时立即发送，定时器和 Promise 触发的提交在微任务中发送，页面卸载后丢弃。每次 React 提交仍会遍历节点树。分段、`onLayout` 和列表窗口化已在微信开发者工具 2.02.2609250（基础库 3.18.1，iOS 模拟器）用 [`examples/Verify.tsx`](../examples/Verify.tsx) 验证：20 层嵌套、跨分段测量、嵌套 `Pressable` 只触发最内层、2000 行 `FlatList` 滚动与 `onEndReached`。自动化工具无法选中 `virtualHost` 分段内部的节点，分段内的点击经组件实例的 `onWeappEvent` 验证，未用真实触摸；真机和 Android 尚未测试。`scroll-view` 默认带 `enable-flex`，且 `View` 默认 `min-width/min-height: 0`，与 React Native 的 Yoga 布局一致。

`View`、`Text`、`Image`、`ScrollView`、`TextInput`、`Pressable` 及 Touchable 系列支持 `onLayout`。首次渲染和测量矩形变化（按两位小数去重）时回调；父节点能在同一次微信选择器查询中测量时，`x`、`y` 相对父宿主节点，否则相对页面 viewport。重新测量发生在相关 React 提交完成渲染后以及窗口尺寸变化时。微信端已知限制：仅由兄弟或祖先布局引起、且节点自身子树没有 React 变化的尺寸变化不会触发重新测量。浏览器端使用 `offset*` 几何值、`ResizeObserver` 和窗口 `resize`；因为宿主视图默认 `position:relative`，`offsetLeft/Top` 通常就是父相对坐标。

`useWindowDimensions` 订阅窗口变化，适合响应式布局。`SafeAreaProvider initialMetrics={initialWindowMetrics}` 使用初始快照完成首屏渲染，挂载后使用实时数据。微信端的旋转行为由模拟 API 测试覆盖，尚未在真机验证。浏览器尺寸变化通过已构建的 Web 预览在 jsdom 验证。[React Native useWindowDimensions](https://reactnative.dev/docs/usewindowdimensions)，[Safe Area Provider](https://github.com/AppAndFlow/react-native-safe-area-context/blob/main/src/SafeAreaContext.tsx)

`AppState` 描述应用前后台，Expo Router 的 `useIsFocused` 描述页面焦点。微信由生成的 `App.onShow` 和 `App.onHide` 维护状态，Web 使用 `document.visibilitychange`。原生 `inactive`、`focus`、`blur` 和 `memoryWarning` 暂未映射。[React Native AppState](https://reactnative.dev/docs/appstate)，[微信 App 生命周期](https://developers.weixin.qq.com/miniprogram/dev/reference/api/App.html)

`scrollToIndex` 和 `scrollToItem` 都支持 `viewPosition` 与 `viewOffset`。正 `viewOffset` 会让目标项沿滚动轴远离可视区域起点。`initialScrollIndex` 会等目标项存在后再执行首次滚动。

列表窗口化先按 `initialNumToRender` 渲染，再根据 viewport 和 `windowSize` 扩展；不可视区域用估算尺寸占位，测量到单元格后修正。尺寸估算只使用当前数据中的行。滚动时复用布局结果并通过二分查找定位窗口。切换滚动轴时使用该轴的视口和滚动坐标，并重新测量行。估算尺寸被实测尺寸纠正时可能出现滚动锚定抖动，固定尺寸列表可用 `getItemLayout` 提供每行的 `length` 与 `offset`。偏移量从数据区起点算起，列表头单独测量。多列与分组列表会分别记录每一行的尺寸，支持包含分隔符的自定义键。相邻偏移量之间的空间计入行占用尺寸，可包含分隔线或留白。`onEndReached` 在 JS 中按估算内容长度计算，不再依赖原生 `scrolltolower`；`scrollEventThrottle` 目前忽略，`minimumViewTime` 和 `waitForInteraction` 可见性配置也忽略。

组件接口、事件及样式采用已测试的兼容子集。`Animated` 使用共享的 JS 帧调度器。动画样式更新会触发 React 渲染，微信端通过 `setData` 发送实际变化。动画组件通过 `AnimatedStyleProp` 接受 `style` 和 `transform` 中的动画节点。每个数值同时由一个动画驱动。启动新动画或调用 `setValue` 会结束旧动画。偏移量独立于动画更新。插值和派生值仅在有监听器时订阅上游值，动画组件卸载时会释放它的监听器。组合动画可以重复启动。再次启动会结束仍在运行的上一轮，并回调 `{ finished: false }`。`parallel` 只在所有子动画完成时返回 `{ finished: true }`。`resetAnimation` 恢复构造时的数值并保留偏移量。`loop` 默认在每轮开始前重置子动画，可用 `resetBeforeIteration: false` 关闭。Expo 原生模块和第三方原生组件属于独立的适配范围。[原型调研](../expo-weapp-research/README.md)


`useNativeDriver: true` 当前仍走同一 JS 驱动，包括 transform/opacity；不是 `wx.createAnimation` 或浏览器原生驱动，也不会减少每帧 `setData`。自定义 easing、共享值、非 transform/opacity 样式、监听、停止读值及重启动画保持现有行为。原生/CSS 路径的评估与未满足的语义门槛见[渲染性能基线](rendering-baseline.md#p1-5原生动画评估与-js-回退)。

`Animated.diffClamp` 累加相邻输入的差值并限制输出，适合滚动标题栏。输入远超上限时，滚动反向仍会立即改变输出。`Animated.event` 按位置读取每个参数，并在更新动画值后调用 `listener`。Showcase 的「动画」页面包含可滚动的折叠标题栏。[React Native Animated](https://reactnative.dev/docs/animated#diffclamp)
