# RN API 兼容性矩阵

`Partial` 表示已实现有限子集或宿主语义明确不同。`Shim Required` 表示可包装现有能力。`Rewrite Required` 表示要重新实现重要语义。`Unsupported` 表示目前架构无法等价实现。`Unverified` 表示尚缺执行或源码证据。P0 为同源计数器，P1 为首个业务页面，P2 为后续评估。矩阵的宿主对应关系来自源码和接口，只有计数器所用子集已在模拟器验证。

| API | RNW 实现方式 | 微信等价能力 | 可复用程度 / 状态 | 复杂度 | 语义差异 | 优先级 |
|---|---|---|---|---|---|---|
| View | div、ref、布局与 responder hooks | view | props 子集 / Partial | 低 | 布局默认值和 box model | P0 |
| Text | div/span、TextAncestorContext | text | Context 思路 / Partial | 中 | 行内嵌套、截断、继承 | P0 |
| Image | ImageLoader、CSS background | image | 缩放枚举 / Partial | 中 | 数字 asset ID、load/error、布局 | P1 |
| ImageBackground | View + absolute Image | view + image | 组合 / Shim Required | 低 | 内容层与 transform | P2 |
| Pressable | PressResponder、View | view 的 tap/touch | tap / Partial | 中 | press retention、键盘、焦点 | P0 |
| TouchableOpacity | PressResponder + opacity | view style / hover-class | 组合 / Shim Required | 中 | 反馈时序和禁用 | P1 |
| TouchableHighlight | responder、underlay | view / hover-class | 组合 / Shim Required | 中 | underlay 与单子元素契约 | P2 |
| TextInput | input/textarea、selection | input、textarea | 文本子集 / Partial | 高 | IME、光标、controlled suppression | P1 |
| ScrollView | overflow + DOM scroll | scroll-view | 纵向子集 / Partial | 中 | 固定高度、滚动事件、惯性 | P1 |
| FlatList | vendor VirtualizedList | scroll-view、recycle-view 因目标而异 | 算法 / Rewrite Required | 高 | 虚拟窗口、测量与回收 | P1 |
| SectionList | vendor VirtualizedSectionList | 分组列表 | 算法 / Rewrite Required | 高 | sticky、窗口与可见性 | P2 |
| Modal | React DOM portal、focus trap | 自定义 overlay、根容器 | 布局思路 / Rewrite Required | 高 | 原生组件层级、可访问性、返回 | P2 |
| Switch | DOM checkbox | switch | 状态映射 / Shim Required | 低 | change payload 与默认色 | P1 |
| ActivityIndicator | CSS keyframes 与 SVG | view/CSS 或图片 | 样式思路 / Shim Required | 低 | 动画、停用和尺寸 | P1 |
| KeyboardAvoidingView | JS 容器布局和键盘事件 | 键盘高度与 resize | 结构 / Rewrite Required | 高 | resize/avoid、页面滚动 | P2 |
| RefreshControl | 占位视图 | scroll-view refresher | props / Shim Required | 中 | 容器级刷新协议 | P2 |
| StyleSheet.create | 规则预处理与 CSS 注册 | JS style object | API 子集 / Partial | 中 | 动态 style、stylesheet 是否生成 | P0 |
| StyleSheet.flatten | 合并样式 | JS 对象 | 语义子集 / Partial | 低 | RN 平台 style 字段与数组 | P0 |
| Flexbox | CSS flex | WXSS flex | 属性子集 / Partial | 高 | Yoga shrink、basis、gap、align 默认值 | P0 |
| 默认 flexDirection | View 样式 column | WXSS column | 可映射 / Partial | 低 | 手写宿主 view 默认 block | P0 |
| 数字尺寸单位 | normalizeValueWithProperty | 内联 px 或 rpx | 属性表 / Partial | 中 | 采用逻辑 px，hairline 与缩放需测试 | P0 |
| 百分比尺寸 | CSS 字符串 | WXSS 百分比 | 值透传 / Partial | 中 | 父尺寸、绝对定位和百分比基准 | P0 |
| Position | CSS position | WXSS position | 最小 relative / Partial | 中 | containing block 与 stacking | P1 |
| Transform | RN 数组转 CSS 字符串 | WXSS transform | 值转换 / Shim Required | 中 | 变换顺序、支持集合 | P1 |
| Shadow | boxShadow/textShadow | WXSS shadow | 属性映射 / Shim Required | 中 | iOS shadow、elevation 的实现差异 | P2 |
| Border | CSS border | WXSS border | 值子集 / Partial | 中 | 宽度、圆角裁剪 | P1 |
| Text inheritance | Context + 样式 | text 嵌套 | Context 思路 / Shim Required | 中 | view 与 text 跨节点继承 | P1 |
| PixelRatio | devicePixelRatio | getWindowInfo.pixelRatio | 接口 / Shim Required | 低 | fontScale、roundToNearestPixel | P1 |
| Safe Area | CSS env / 外部库 | getWindowInfo.safeArea | 值转译 / Shim Required | 中 | viewport、系统栏和导航栏坐标系 | P1 |
| onLayout | ResizeObserver + UIManager | boundingClientRect + 生命周期 | 无直接复用 / Shim Required | 高 | 事件序列与子组件 scope | P1 |
| measure | getBoundingClientRect | selector query | 语义重写 / Rewrite Required | 高 | 父坐标、页面坐标及异步 | P1 |
| measureInWindow | client rect | selector query + viewport | 语义重写 / Rewrite Required | 高 | 窗口原点与状态栏 | P1 |
| onPress | PressResponder + click | bindtap 经 Taro onClick | tap / Partial | 低 | 移动和取消状态、事件字段 | P0 |
| onLongPress | 计时器与 responder | longpress | 映射 / Shim Required | 中 | 触发阈值及是否同时 tap | P1 |
| onPressIn | responder 激活 | touchstart | 映射 / Shim Required | 中 | retention、延迟 | P1 |
| onPressOut | responder 结束 | touchend/cancel | 映射 / Shim Required | 中 | 取消和移出状态 | P1 |
| onChangeText | TextInput 读取 DOM value | input.detail.value | 值映射 / Partial | 低 | 输入法 composition 与 selection | P1 |
| onScroll | ScrollViewBase 合成事件 | bindscroll | 映射 / Shim Required | 中 | offset、viewport、节流与同步 | P1 |
| Touch events | DOM TouchEvent 与 responder | touch 事件 | normalize / Shim Required | 中 | identifier、坐标与传播 | P1 |
| Responder System | 全局监听、祖先竞争 | bind/catch 与目标分发 | 状态机思路 / Rewrite Required | 高 | 协商、capture、cancel | P2 |
| Gesture handling | pointer 或手势库 | touch、Skyline 手势 | 业务手势 / Rewrite Required | 高 | JS 与视图线程、并发手势 | P2 |
| Ref forwarding | DOM refs | TaroElement/微信实例 | React forwarding / Partial | 中 | ref 实际类型、测量方法 | P1 |
| Imperative handles | focus、blur、scrollTo、measure | selector query、组件实例 | React hook / Shim Required | 高 | 异步、页面解绑 | P1 |
| Platform | 字面量 web 与 select | build target | 简单实现 / Partial | 低 | TypeScript union、native fallback | P0 |
| AppState | document.visibilityState | onAppShow/onAppHide 与页面事件 | 映射 / Shim Required | 中 | inactive/background 区别 | P1 |
| Dimensions | visualViewport、screen | getWindowInfo、onWindowResize | 计算接口 / Shim Required | 中 | window/screen、分屏 | P1 |
| useWindowDimensions | React 订阅 Dimensions | resize listener | hook / Shim Required | 中 | 首值、卸载与旋转 | P1 |
| Linking | location/window.open | 小程序路由、navigateToMiniProgram | 部分映射 / Rewrite Required | 高 | URL scheme、分享、合法外跳 | P2 |
| Keyboard | Web focus 与键盘推断 | onKeyboardHeightChange/hideKeyboard | 映射 / Shim Required | 中 | iOS/Android 时序 | P1 |
| BackHandler | Web 兼容入口与路由 | navigateBack、页面生命周期 | 页面路由 / Rewrite Required | 高 | 系统行为及拦截限制 | P2 |
| Appearance | matchMedia | getAppBaseInfo、onThemeChange | 映射 / Shim Required | 中 | 系统主题、手动覆盖 | P2 |
| AccessibilityInfo | 浏览器能力有限 | 微信组件可访问性字段 | 角色映射 / Unverified | 高 | 读屏状态、焦点、announce | P2 |
| Animated | vendor Animated + CSS/DOM 更新 | animation、CSS、Skyline worklet | 插值等 / Rewrite Required | 高 | 帧通信成本与 native driver | P2 |
| Reanimated | 自身 JS/Web 适配 | Skyline worklet | API 合约整体 / Unsupported | 高 | worklet runtime/JSI 与 shared value | P2 |
| Gesture Handler | 自身 Web pointer 后端 | 原生触摸/手势 API | 语义重做 / Rewrite Required | 高 | 手势仲裁与原生线程 | P2 |
| react-native-svg | Web 走 SVG DOM | 图片 / canvas / Skyline 能力 | 静态图形 / Rewrite Required | 高 | 动态 DOM、filter、事件、测量 | P2 |
| react-native-screens | Web 容器，native 是 screen manager | 微信原生页面 | 原库语义 / Unsupported | 高 | stack presentation、生命周期 | P2 |
| react-native-safe-area-context | CSS env 与 Context | getWindowInfo.safeArea | Context / Shim Required | 中 | inset、嵌套 provider、旋转 | P1 |
| NativeWind | CSS interop / 平台相关生成 | WXSS 与 inline style | 编译可研究 / Unverified | 高 | 伪类、运行时响应样式、宏 | P2 |

[RNW exports](https://github.com/necolas/react-native-web/tree/0.21.4/packages/react-native-web/src/exports) · [Taro 内置组件](https://docs.taro.zone/docs/components-desc) · [Taro API](https://docs.taro.zone/docs/apis/)
