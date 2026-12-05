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

构建按 `.weapp.*`、`.native.*`、普通扩展名的顺序解析模块。`react-native/Libraries/...` 和 `react-native/src/...` 深导入不会加载 RN 的 Flow 源码：常用内部模块（如 `codegenNativeComponent`、`TextInputState`、`AppContainer`、`PressabilityDebug`、`Platform` 等）显式映射到兼容实现，未知深路径替换为调用时抛错的空实现，并在构建输出一行警告。使用了尚未提供的 `react-native` 顶层导出时构建仍会完成，输出一行缺失导出摘要；缺失绑定在运行时为 `undefined`。深层树按 16 层为边界拆成由 `virtualHost` 自定义组件递归渲染的分段，因此不再限制宿主节点层数；该组件需要基础库 2.11.2 或更高版本。位于分段边界的 `Text` 不能把自定义组件放进 `text`，其更深子孙会合并成纯文本。模板节点定义只生成一次到 `templates/node.wxml`，各页面和分段组件通过 `<import>` 共享。页面首次提交节点树，后续通过 `setData` 更新变化字段。普通数组缩短时替换子列表，增长或换序按位置更新或回退为整数组。需要全量挂载的长列表可对照可选的 [按宿主 ID 传输](rendering-baseline.md#长列表按宿主-id-传输)。同一轮内的多次提交（例如一次选择器查询回调里多个 `onLayout` 各自触发的更新）合并为一次 `setData`：事件分发结束时立即发送，定时器和 Promise 触发的提交在微任务中发送，页面卸载后丢弃。每次 React 提交仍会遍历节点树。分段、`onLayout` 和列表窗口化已在微信开发者工具 2.02.2609250（基础库 3.18.1，iOS 模拟器）用 [`examples/Verify.tsx`](../examples/Verify.tsx) 验证：20 层嵌套、跨分段测量、嵌套 `Pressable` 只触发最内层、2000 行 `FlatList` 滚动与 `onEndReached`。自动化工具无法选中 `virtualHost` 分段内部的节点，分段内的点击经组件实例的 `onWeappEvent` 验证，未用真实触摸；真机和 Android 尚未测试。`scroll-view` 默认带 `enable-flex`，且 `View` 默认 `min-width/min-height: 0`，与 React Native 的 Yoga 布局一致。

`View`、`Text`、`Image`、`ScrollView`、`TextInput`、`Pressable` 及 Touchable 系列支持 `onLayout`。首次渲染和测量矩形变化（按两位小数去重）时回调；父节点能在同一次微信选择器查询中测量时，`x`、`y` 相对父宿主节点，否则相对页面 viewport。重新测量发生在相关 React 提交完成渲染后以及窗口尺寸变化时。微信端已知限制：仅由兄弟或祖先布局引起、且节点自身子树没有 React 变化的尺寸变化不会触发重新测量。浏览器端使用 `offset*` 几何值、`ResizeObserver` 和窗口 `resize`；因为宿主视图默认 `position:relative`，`offsetLeft/Top` 通常就是父相对坐标。

`useWindowDimensions` 订阅窗口变化，适合响应式布局。`SafeAreaProvider initialMetrics={initialWindowMetrics}` 使用初始快照完成首屏渲染，挂载后使用实时数据。微信端的旋转行为由模拟 API 测试覆盖，尚未在真机验证。浏览器尺寸变化通过已构建的 Web 预览在 jsdom 验证。[React Native useWindowDimensions](https://reactnative.dev/docs/usewindowdimensions)，[Safe Area Provider](https://github.com/AppAndFlow/react-native-safe-area-context/blob/main/src/SafeAreaContext.tsx)

`AppState` 描述应用前后台，Expo Router 的 `useIsFocused` 描述页面焦点。微信由生成的 `App.onShow` 和 `App.onHide` 维护状态，Web 使用 `document.visibilitychange`。原生 `inactive`、`focus`、`blur` 和 `memoryWarning` 暂未映射。[React Native AppState](https://reactnative.dev/docs/appstate)，[微信 App 生命周期](https://developers.weixin.qq.com/miniprogram/dev/reference/api/App.html)

`scrollToIndex` 和 `scrollToItem` 都支持 `viewPosition` 与 `viewOffset`。正 `viewOffset` 会让目标项沿滚动轴远离可视区域起点。`initialScrollIndex` 会等目标项存在后再执行首次滚动。

列表窗口化先按 `initialNumToRender` 渲染，再根据 viewport 和 `windowSize` 扩展；不可视区域用估算尺寸占位，测量到单元格后修正。尺寸估算只使用当前数据中的行。滚动时复用布局结果并通过二分查找定位窗口。切换滚动轴时使用该轴的视口和滚动坐标，并重新测量行。估算尺寸被实测尺寸纠正时可能出现滚动锚定抖动，固定尺寸列表可用 `getItemLayout` 提供每行的 `length` 与 `offset`。偏移量从数据区起点算起，列表头单独测量。多列与分组列表会分别记录每一行的尺寸，支持包含分隔符的自定义键。相邻偏移量之间的空间计入行占用尺寸，可包含分隔线或留白。`onEndReached` 在 JS 中按估算内容长度计算，不再依赖原生 `scrolltolower`；`scrollEventThrottle` 目前忽略，`minimumViewTime` 和 `waitForInteraction` 可见性配置也忽略。

组件接口、事件及样式采用已测试的兼容子集。`Animated` 使用共享的 JS 帧调度器。动画样式更新会触发 React 渲染，微信端通过 `setData` 发送实际变化。动画组件通过 `AnimatedStyleProp` 接受 `style` 和 `transform` 中的动画节点。每个数值同时由一个动画驱动。启动新动画或调用 `setValue` 会结束旧动画。偏移量独立于动画更新。插值和派生值仅在有监听器时订阅上游值，动画组件卸载时会释放它的监听器。组合动画可以重复启动。再次启动会结束仍在运行的上一轮，并回调 `{ finished: false }`。`parallel` 只在所有子动画完成时返回 `{ finished: true }`。`resetAnimation` 恢复构造时的数值并保留偏移量。`loop` 默认在每轮开始前重置子动画，可用 `resetBeforeIteration: false` 关闭。Expo 原生模块和第三方原生组件属于独立的适配范围。[原型调研](expo-weapp-research/README.md)


`useNativeDriver: true` 当前仍走同一 JS 驱动，包括 transform/opacity；不是 `wx.createAnimation` 或浏览器原生驱动，也不会减少每帧 `setData`。自定义 easing、共享值、非 transform/opacity 样式、监听、停止读值及重启动画保持现有行为。原生/CSS 路径的评估与未满足的语义门槛见[渲染性能基线](rendering-baseline.md#p1-5原生动画评估与-js-回退)。

`Animated.diffClamp` 累加相邻输入的差值并限制输出，适合滚动标题栏。输入远超上限时，滚动反向仍会立即改变输出。`Animated.event` 按位置读取每个参数，并在更新动画值后调用 `listener`。Showcase 的「动画」页面包含可滚动的折叠标题栏。[React Native Animated](https://reactnative.dev/docs/animated#diffclamp)

## 微信原生组件与逃生口边界

### 当前可用范围

`requireNativeComponent(name)` 和 `codegenNativeComponent(name)` 目前都返回普通 `View` 包装，不读取名称，也不会注册或渲染对应的微信组件；不能把构建成功当作第三方原生组件已适配。实现见 [`packages/components/src/native-component.ts`](../packages/components/src/native-component.ts)。

| 微信组件 | 当前实现 | Web 预览 |
| --- | --- | --- |
| `video` | 固定宿主支持 `WeappNative` 的声明式属性/事件，以及 [shim 表](shims.md)中的 `expo-video` / `expo-av` 播放器。 | HTML `<video>`，不是微信原生播放器或同层渲染验证。 |
| `camera` | 已有固定宿主和 `expo-camera` 适配，不代表任意相机原生能力都可用。 | 不请求浏览器相机，显示不可用提示。 |
| `map`、`web-view` | 固定宿主通过 `WeappNative` 提供下述白名单内的属性和事件。 | 显示不可用占位，不请求地图、加载网页或伪造原生事件。 |
| `canvas`、`live-player`、`live-pusher`、用户自定义组件 | 尚未提供原生逃生口。 | 不模拟原生能力成功。 |

### `WeappNative`

从 `react-native-weapp/wx` 导入统一包装，`type` 当前仅支持 `map`、`video`、`web-view`，`attributes` 和 `events` 的键与微信 WXML 属性及事件名一致：

```tsx
import { WeappNative } from 'react-native-weapp/wx';

<WeappNative type="map" testID="map" style={{ width: 300, height: 200 }}
  attributes={{ id: 'map-native', longitude: 116.3, latitude: 39.9, markers: [] }}
  events={{ markertap: event => console.log(event.nativeEvent.markerId) }} />;
<WeappNative type="video" attributes={{ id: 'video-native', src: '/assets/clip.mp4', controls: true }}
  events={{ timeupdate: event => console.log(event.nativeEvent.currentTime) }} />;
<WeappNative type="web-view" attributes={{ src: 'https://example.invalid/' }}
  events={{ message: event => console.log(event.nativeEvent.data) }} />;
```

属性和事件仅接受 [`types/wx.d.ts`](../types/wx.d.ts) 与 [`packages/host-spec/src/host.ts`](../packages/host-spec/src/host.ts)列出的内容；未知名称、回调放入属性、循环对象、非有限数值和其他无法 JSON 传输的值会报错。数组与对象在每次渲染时复制为快照，后续原地修改不会改写已经提交的数据。组件是叶子节点，不接受 children；`style`、`testID`、`nativeID`、`pointerEvents` 与 `onLayout` 沿用本库的宿主约定。事件以 `event.nativeEvent` 保留微信 `detail`；地图 `regionchange` 的 `begin`/`end` 类型及顶部 `causedBy` 也保留，不伪造成统一状态。

地图和视频若同时提供 `attributes.id` 与 `testID`，微信原生 `id` 优先用于 MapContext/VideoContext；`testID` 同时写入 `data-testid`，此时不能再用 `#testID` 选择该元素。未提供原生 `id` 时仍以 `testID`（或 `nativeID`）作为 `id`。模板不会重复输出 `id`；现有 Expo 视频生成的播放器 ID 仍用于原生上下文。微信视频 `seekcomplete` 的 `position` 在 iOS 为秒、Android 为毫秒；包装保留原始数据，不转换单位。

Web 视频使用 HTML 媒体，仅映射播放、暂停、结束、时间、metadata、缓冲、错误、seek 和全屏等实际浏览器事件；弹幕、进度百分比、投屏、小窗、DRM、微信手势等属性或事件不模拟。微信专有属性的基础库版本、视频资源/DRM 准入及网络域名要求见[视频组件文档](https://developers.weixin.qq.com/miniprogram/dev/component/video.html)，不要在客户端 URL 中放入密钥。地图和网页占位不会加载传入 URL 或发出地图/网页事件。

### 同层渲染与层级

微信[原生组件说明](https://developers.weixin.qq.com/miniprogram/dev/component/native-component.html)区分旧原生层和同层渲染。旧原生层高于普通 WXML 元素，增大普通 `View` 的 `z-index` 不能覆盖；原生组件间的 `z-index` 也不等于普通节点与原生层之间可以任意叠放。`cover-view` / `cover-image` 仅能覆盖部分原生组件，当前库没有开放这两个宿主。

同层渲染解除的是对应组件的旧层级、布局及部分样式限制，不保证内部原生内容响应所有 CSS，也不解除官方列出的事件绑定限制：使用 `bind事件名`，不能依赖 `bind:事件名`、`catch` 或 capture 形式。旧路径还可能不支持 CSS 动画、父级 `overflow` 裁剪或 `position: fixed`；不能仅凭 RN 样式字符串已输出断言效果一致。地图、视频和相机已登记 `bindrendererror`，但真实平台是否触发及具体 detail 均未验证。

[地图文档](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)的组件描述与 Tip 分别写同层渲染从 2.7.0、2.8.0 起支持，两处不一致，不能据此声明一个已验证的统一最低版本。地图坐标采用 GCJ-02；`show-location` 从 3.10.0 起需要位置授权，3.13.2 起未手动申请时可能自动申请，不能把声明当作已获授权，定位与隐私声明仍遵守 [定位 shim 边界](shims.md)。地图服务 key、准入及付费能力也不由构建器自动配置。

[`web-view` 文档](https://developers.weixin.qq.com/miniprogram/dev/component/web-view.html)要求页面仅有一个、自动铺满页面并覆盖其他组件，不适合作为任意 `View` 内的局部嵌入。组件只支持 WebView 渲染框架，个人类型账号不支持；业务域名及嵌套 iframe 域名需按微信规则配置，不能绕过后台校验。`bindmessage` 在后退、销毁、分享及指定版本的复制链接等时机触发，`detail.data` 是多次 `postMessage` 参数组成的数组，不是实时消息流；`bindload` 为 `{ src }`，`binderror` 为 `{ url, fullUrl }`，不能擅自统一为另一种事件对象。

微信开发者工具用 Web 模拟原生组件，不能可靠复现真实原生层和同层失败。2026-12-03 的 Node VM 覆盖 16 层静态模板、页面/递归 segment 事件、属性更新与卸载；真实浏览器验证了地图/网页占位、普通视频元素、更新以及不触发原生事件。截图保存在本地 `/tmp/rnw-plan-weapp-native-preview-complete.png`。本库地图、网页逃生口的微信开发者工具和 iOS/Android 真机行为、原生层级、权限及网页域名均**未验证**；未配置业务域名、申请地图服务或上传发布。

### 构建期 `usingComponents` 的可行性

源码评估结论：**构建期声明有限名称并生成静态模板可行；仅修改 JSON、运行时拼任意标签不可行。** 当前没有 `usingComponents` 配置项或对应公共组件，不能直接把下述前提作为已有功能使用。

- [`packages/host-spec/src/host.ts`](../packages/host-spec/src/host.ts)决定可挂载类型及模板消费的属性、事件；[`packages/cli/src/build/template.ts`](../packages/cli/src/build/template.ts)在全部 16 个深度生成字面标签。新增名称必须进入这两者共同使用的构建期清单，运行时只能引用已声明名称，不能根据字符串动态生成任意 WXML。
- [`packages/cli/src/build/project.ts`](../packages/cli/src/build/project.ts)目前只给每个页面和 `rn-segment` 注册递归 segment。所有消费共享模板的页面及 segment 都必须能解析新增组件注册，不能只验证页面 JSON 而跳过深层子树；采用逐个注册或微信的全局组件配置，都需要检查递归 segment 的实际解析。第三方组件内部依赖仍由它自己的组件 JSON 管理。
- 本地组件需要完整的 JS、WXML、WXSS、WXS、资产和组件依赖。构建接入必须限定获准的本地根目录并检查真实路径、越界、符号链接、名称与输出碰撞，不能直接递归复制任意路径；组件代码在小程序中执行，不是安全沙箱。npm 组件、插件及远程下载不能默认视为同一种本地接入。
- 名称、属性和事件清单须在构建边界验证，并保留既有内置宿主及 `rn-segment`。当前 renderer 会序列化传入的 `attributes` 对象，模板清单并不会自动清理其中未消费的值；现有 `WeappNative` 在包装边界过滤并复制可传输的属性，未来自定义组件也不能把回调放进 `setData`。属性、事件和宿主声明还需与 Web 同步，Web 的自定义组件应使用明确占位，不自动请求 URL 或伪造原生消息。
- 子节点、slot、generics、externalClasses 与命令式 ref 是独立契约，不能从“叶子组件可声明”推导出全面支持。新增宿主不得自动扩入静态岛，也不能改变已有相机、视频的 PageContext、节点身份或 segment 所有权。

验收需要覆盖全部模板深度、Page/segment JSON、组件依赖复制、重建隔离、非法输入、属性更新、类型切换重挂载、卸载后的旧事件，以及真实 Web 预览。fake `wx` 和 Node VM 只能验证生成及运行时协议，不能证明真实微信组件注册、slot、网页账号准入或原生层级已经工作。
