# react-native-weapp

`react-native-weapp` 将 React Native 0.88 的核心组件编译成微信小程序工程。业务页面沿用 `import { View, Text } from 'react-native'`。CLI 在小程序构建中将这些导入解析到微信版本。

## 运行看板示例

在仓库根目录执行以下命令。构建需要 Node 20.19+ 或 22.12+，运行时使用 React 19.3.0。

```sh
npm install
npm run build:example
npm test
```

在微信开发者工具导入 `dist-weapp/`。仓库自带的 [构建配置](weapp.config.mjs) 直接使用 [Expo 看板源码](expo-weapp-research/experiments/04-rn-adapter/expo/src/LayoutLab.tsx)。测试会生成双页工程，并执行编译后的页面代码来验证周期切换、订单筛选和页面卸载。

用 `npm run build:components` 构建 [组件示例](examples/Components.tsx)，在开发者工具导入 `dist-weapp-components/`。示例覆盖本地图片、受控输入、开关、下拉刷新、列表、弹层和抽屉。`npm test` 还会执行该产物并核对这些组件的事件和状态更新。

## 在 Expo 项目中集成

Expo 的 iOS、Android 和 Web 继续使用原来的入口及构建命令。微信构建由 `react-native-weapp` CLI 负责，业务组件仍然从 `react-native` 导入，CLI 在打包时将这些导入解析到微信实现。

### 1. 安装构建依赖

在本仓库根目录运行 `npm pack`，得到 `react-native-weapp-0.1.0.tgz`。切换到 Expo 项目根目录，确认项目的 React 版本是 `19.3.0`，然后把 tarball 作为开发依赖安装。React 版本不同时，先核对 Expo SDK 支持的版本。

```sh
npm ls react --depth=0
npm install -D /path/to/react-native-weapp-0.1.0.tgz
```

### 2. 配置共享页面

在 Expo 项目根目录创建 `weapp.config.mjs`。`pages` 的键是微信页面路径，值是相对于配置文件的组件文件路径。第一个页面是小程序首页。每个文件默认导出 React 组件，组件可通过 `query` prop 读取小程序页面参数。

```js
export default {
  pages: {
    'pages/index/index': './src/screens/Home.tsx',
  },
  window: { navigationBarTitleText: '我的应用' },
};
```

普通 Expo 项目可以直接配置 `./App.tsx`，前提是它默认导出兼容的页面组件。若项目有自定义启动文件，页面路径指向组件文件，Expo 的启动注册留在原入口。

使用 Expo Router 的项目可以把页面组件放在 `src/screens/Home.tsx`，再从 `app/index.tsx` 导出给 Expo 使用。微信 CLI 根据 `pages` 配置生成路由。`Stack`、`useRouter` 等调用留在 Expo 的路由文件里，涉及导航的共享组件可通过 props 接收回调。[Expo Router 文档](https://docs.expo.dev/router/introduction/)

```tsx
// app/index.tsx
export { default } from '../src/screens/Home';
```

### 3. 构建并在微信开发者工具打开

```sh
npx --no-install react-native-weapp
```

在微信开发者工具导入生成的 `dist-weapp/`。本地模拟器可以先用默认的 `touristappid`，也可以在 `weapp.config.mjs` 中通过 `appid` 指定项目的 AppID。`outDir` 可以改为其他目录名，路径仍相对于配置文件。重建会替换上次生成的目录，业务源码放在目录外。默认长度单位是 `px`；配置 `unit: 'rpx'` 后数值长度按 `rpxRatio`（默认 2，对应 375dp 设计宽度）换算为 rpx，浏览器预览始终使用 px。

仓库里的「北岛咖啡」用的是同一份 Expo 页面。[页面源码](expo-weapp-research/experiments/04-rn-adapter/expo/src/LayoutLab.tsx) · [微信构建配置](weapp.config.mjs)

## 浏览器预览构建

配置 `web: true` 或 `web: { outDir: 'dist-web', title: '我的应用' }` 后，CLI 会同时生成可用浏览器打开的 `index.html` 和单文件 `app.js`，路由使用 `#/pages/index/index?name=x` 形式的 hash。Web 端暂不支持下拉刷新；`Platform.OS` 目前仍固定为 `weapp`，不会改变 `.weapp.*` 模块解析。

## 组件兼容范围

| React Native 组件 | 微信端行为 |
| --- | --- |
| `View`、`Text` | 原生 `view`、`text`，支持样式、测试 ID、嵌套文本及文本按压。 |
| `Image`、`ImageBackground` | 原生 `image`。支持 `{ uri }`、静态图片导入和 `require()`、四种缩放模式及加载事件。静态资源按内容哈希复制到 `assets/`，布局可通过 `style` 指定尺寸。 |
| `TextInput` | 原生 `input`、`textarea`，支持受控与非受控值、输入和提交事件、焦点、只读及常用键盘配置。输入法候选、光标和选择范围仍需平台验证。 |
| `Button`、`Switch`、`ActivityIndicator`、`ProgressBarAndroid` | 原生按钮、开关、进度条及 WXSS 加载动画。 |
| `Pressable` 和四种 `Touchable` | 点击、长按、按压状态、禁用及透明度或背景反馈。Android 水波纹映射为背景高亮。 |
| `ScrollView`、`RefreshControl` | 原生横向或纵向滚动、偏移回调、`scrollTo`、`scrollToEnd` 和纵向下拉刷新。 |
| `FlatList`、`SectionList`、`VirtualizedList`、`VirtualizedSectionList` | 数据项、分组、表头表尾、空状态、分隔线和多列通过 `ScrollView` 组合。列表按滚动位置窗口化渲染，用上下占位视图维持估算内容尺寸；支持批量渲染、横向列表、`getItemLayout`、末端回调、可见项回调和 `scrollToIndex` 等引用方法。`inverted` 暂不支持。 |
| `Modal`、`DrawerLayoutAndroid` | 页内遮罩弹层及可通过引用打开和关闭的抽屉。系统返回键、原生弹窗层级和抽屉滑动手势待适配。 |
| `SafeAreaView`、`KeyboardAvoidingView` | 底部安全区 CSS 和键盘高度事件适配。 |
| `InputAccessoryView`、`StatusBar` | 输入工具栏显示为页内区域。状态栏颜色传给微信导航栏接口。 |
| `Dimensions`、`useWindowDimensions`、`PixelRatio` | 读取微信窗口信息和像素比，支持窗口尺寸变化监听。 |
| `Alert`、`Keyboard`、`Appearance`、`useColorScheme` | 映射微信模态框、键盘高度、深浅色主题及对应监听；多按钮 Alert 使用 ActionSheet。 |
| `Vibration`、`ToastAndroid`、`AppState` | 映射震动、无图标提示及应用前后台状态。 |
| `Animated`、`Easing`、`useAnimatedValue` | JS 驱动的数值、插值、派生值、timing/spring/decay、组合动画和动画样式组件。 |

另外，构建可解析 RN 0.88 的 `experimental_LayoutConformance`、`unstable_NativeView`、`unstable_NativeText`、`unstable_VirtualView`、`unstable_VirtualColumn` 和 `unstable_VirtualRow`，以普通布局或全量渲染承载内容。`StyleSheet` 支持 `create`、`flatten`、`compose`、`absoluteFillObject`、基础 Flexbox、尺寸、transform、matrix 和 `transformOrigin`。阴影、`elevation`、`boxShadow`、文字阴影、`fontVariant`、渐变、滤镜、gap、`outline*`、混合模式和逻辑方向属性会转换为 CSS；`elevation` 是近似阴影，逻辑属性按 LTR 映射为 left/right。`Platform.OS` 为 `weapp`，`select` 优先 `weapp`，其次 `default`。

构建优先解析 `.weapp.*` 模块。深层树按 16 层为边界拆成由 `virtualHost` 自定义组件递归渲染的分段，因此不再限制宿主节点层数；该组件需要基础库 2.11.2 或更高版本。位于分段边界的 `Text` 不能把自定义组件放进 `text`，其更深子孙会合并成纯文本。页面首次提交节点树，后续通过 `setData` 更新变化字段，子节点成员或顺序变化时替换对应子列表。每次 React 提交仍会遍历节点树。分段、`onLayout` 和列表窗口化已在微信开发者工具 2.02.2609250（基础库 3.18.1，iOS 模拟器）用 [`examples/Verify.tsx`](examples/Verify.tsx) 验证：20 层嵌套、跨分段测量、嵌套 `Pressable` 只触发最内层、2000 行 `FlatList` 滚动与 `onEndReached`。自动化工具无法选中 `virtualHost` 分段内部的节点，分段内的点击经组件实例的 `onWeappEvent` 验证，未用真实触摸；真机和 Android 尚未测试。`scroll-view` 默认带 `enable-flex`，且 `View` 默认 `min-width/min-height: 0`，与 React Native 的 Yoga 布局一致。

`View`、`Text`、`Image`、`ScrollView`、`TextInput`、`Pressable` 及 Touchable 系列支持 `onLayout`。首次渲染和测量矩形变化（按两位小数去重）时回调；父节点能在同一次微信选择器查询中测量时，`x`、`y` 相对父宿主节点，否则相对页面 viewport。重新测量发生在相关 React 提交完成渲染后以及窗口尺寸变化时。微信端已知限制：仅由兄弟或祖先布局引起、且节点自身子树没有 React 变化的尺寸变化不会触发重新测量。浏览器端使用 `offset*` 几何值、`ResizeObserver` 和窗口 `resize`；因为宿主视图默认 `position:relative`，`offsetLeft/Top` 通常就是父相对坐标。

列表窗口化先按 `initialNumToRender` 渲染，再根据 viewport 和 `windowSize` 扩展；不可视区域用估算尺寸占位，测量到单元格后修正。估算尺寸被实测尺寸纠正时可能出现滚动锚定抖动，固定高度列表建议提供 `getItemLayout`（提供后对应行不再依赖测量）。`onEndReached` 在 JS 中按估算内容长度计算，不再依赖原生 `scrolltolower`；`scrollEventThrottle` 目前忽略，`minimumViewTime` 和 `waitForInteraction` 可见性配置也忽略。

组件接口、事件及样式采用已测试的兼容子集。`Animated` 仅使用 JS 驱动，每帧都会触发 React 提交和 `setData`，不支持原生驱动；动画节点只支持放在 `style` 和 `transform` 中，不支持直接作为其他 props。Expo 原生模块和第三方原生组件属于独立的适配范围。[原型调研](expo-weapp-research/README.md)
