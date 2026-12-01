# React Native Web 宿主依赖

分析基线为本地 npm 包 0.21.4。表中的 DOM 指浏览器节点与其行为，React DOM 栏区分直接与经入口/子组件的间接依赖。CSSOM 含 RNW 样式表注入及节点 `style` 的后续处理。

| RNW 模块 | React DOM | window 或 document | DOM 节点 | CSSOM | 复用评估 |
|---|---|---|---|---|---|
| `View` | 入口 | responder、布局 hooks | ref、测量 | StyleSheet | props 子集可映射，Web hooks 需替换 |
| `Text` | 入口 | responder、布局 hooks | ref，顶层 div、嵌套 span | StyleSheet | 保留 TextAncestorContext 思路，改宿主与样式 |
| `Image` | 入口 | ImageLoader 和设备像素比 | HTML image、测量 | StyleSheet、backgroundImage | 队列与缩放枚举可借鉴，加载器与视图重写 |
| `Pressable` | 入口 | `PressResponder`、hover、全局监听 | 事件目标、activeElement 与捕获 | 样式与光标 | 状态机可抽取，事件输入需重新定义 |
| `TextInput` | 入口 | `TextInputState` | input、textarea、selection、focus | StyleSheet | 宿主、事件与受控状态适配 |
| `ScrollView` | 入口 | `TextInputState` | scrollTop、scrollLeft、scrollTo | overflow CSS | 需宿主适配及滚动事件归一 |
| `FlatList` | 间接 | 通过 ScrollView 与交互调度 | 测量和滚动链路 | 间接 | VirtualizedList 算法可借鉴 |
| `StyleSheet` | 无 | 样式表创建有 DOM 探测 | style 标签与 ShadowRoot | 原子规则写入 | `flatten` 可独立实现，SSR sheet 可探测，原子 CSS 链整体需适配 |
| `Platform` | 无 | 无 | 无 | 无 | 小规模重写，`OS='web'` 改为 `weapp` |
| `AppRegistry` | 直接 | 启动需要 rootTag | render / hydrate、DOM 根节点 | 样式根 | 容器概念可借鉴，由 Taro 接管生命周期 |
| `UIManager` | 无直接 | 布局辅助 | box rect、focus、blur | setNativeProps 写 style | 重写成 selector query 和宿主 API |
| `Animated` | 入口 | 帧调度与宿主 props | animated component 指向宿主 | 样式更新 | JS 数值与插值可研究，驱动、调度、写入独立适配 |
| `createElement` | 无直接 | 样式间接 | HTML 标签和 props | createDOMProps → StyleSheet | React 元素入口可换，Web 语义存在于调用方 |
| 事件系统 | React 事件配合 | 全局监听与捕获 | parentNode、target、selection | 无 | 重写桥接和 responder 语义 |
| 布局测量 | 无直接 | ResizeObserver 与 viewport | offset 和 bounding rect | 间接 | 异步 selector query shim，注意相对坐标 |
| Accessibility | React DOM 属性 | 局部 activeElement | ARIA、HTML 语义标签 | 可隐藏节点 | 角色映射按宿主能力验证 |
| `Dimensions` | 无 | visualViewport、screen、resize | documentElement | 无 | 数据和订阅重写 |
| `useWindowDimensions` | 无 | 经 Dimensions | 间接 | 无 | React hook 结构可原样复用，后端替换 |

[RNW exports](https://github.com/necolas/react-native-web/tree/0.21.4/packages/react-native-web/src/exports) · [RNW modules](https://github.com/necolas/react-native-web/tree/0.21.4/packages/react-native-web/src/modules) · [vendor Animated](https://github.com/necolas/react-native-web/tree/0.21.4/packages/react-native-web/src/vendor/react-native/Animated)

## 实验观察

直连宿主探针记录真实 RNW `View`、`Text`、`Pressable` 的 `React.createElement` 调用。全是 `div`，View 有 `className`、有效的 inline margin，`StyleSheet.create` 的 padding 在 `StyleSheet.getSheet()` 返回的样式表里。单点替换只改一个模块的 resolve 路径，shim 为 21 行，无新增生产依赖。View 和顶层 Text 一起映射到 `view`，原来的 style array 被直接交给宿主，SSR 输出数字索引和对象字符串。此结果证明宿主入口之外至少还要处理 Text 语义和 StyleSheet 序列化。Pressable 的事件兼容性另有源码证据。 [探针](../experiments/04-rn-adapter/expo/test/rnw-probe.cjs) · [单点替换](../experiments/03-rnw-patch/create-element.ts)

保留 RNW 的较窄范围是可测试的纯 JS 函数，例如样式数组合并、插值或可参数化的状态机。保留原子 CSS 可尝试 build-time 提取 WXSS 或将 CSS 类规则与运行时输入做转换，仍需验证动态规则、media query、样式插入顺序、选择器和伪类。RNW 的根依赖 `react-dom`，库级整体 alias 还需处理 RNW 中调用 `render`、`hydrate`、`unmountComponentAtNode` 的入口。
