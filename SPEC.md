# Expo for WeChat Mini Program — 技术调研 Spec

## 1. 项目背景

目前 Expo / React Native 支持以下平台：

- iOS
- Android
- Web

其中 Web 平台通过 `react-native-web` 实现 React Native API 的浏览器兼容。

希望研究是否能够新增 WeChat Mini Program 作为第四个构建目标，使现有 Expo 项目能够直接运行在微信小程序中。

不采用 WebView 套壳方案，而是生成真正的微信小程序代码，能够直接调用微信小程序原生 API。

暂定项目名称：

- `expo-weapp`
- `react-native-weapp`

名称不代表已经确定技术架构。

## 2. 核心目标

实现 Write Once, Run Everywhere：

同一份 Expo / React Native 源代码能够运行在：

- iOS
- Android
- Web
- WeChat Mini Program

理想情况下，原有业务代码不需要修改 import：

```tsx
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import * as Location from 'expo-location';
```

期望的最终开发体验：

```bash
npx expo start --ios
npx expo start --android
npx expo start --web

npx expo-weapp dev
npx expo-weapp build
```

以上命令仅为设计目标，不是现有工具。

## 3. 设计原则

1. 保留 Expo 作为主要开发工具链。
2. 最大程度复用现有开源基础设施。
3. 优先采用 Adapter、Plugin、Alias、Runtime Shim 等机制，而不是维护大型 Fork。
4. 尽可能复用 React Native Web 已有的 API 兼容能力。
5. 尽可能复用 Taro 已有的微信小程序渲染和运行能力。
6. 不依赖 WebView。
7. 支持直接调用微信小程序原生 API。
8. 不要求业务代码迁移到 `@tarojs/components`。
9. 保持现有 iOS、Android 和 Web 构建流程不受影响。
10. 不以百分之百兼容 React Native 生态作为 MVP 的前置要求。

## 4. 调研对象

首先获取并研究以下开源项目的最新稳定版本源码。

### 4.1 核心项目

| 项目 | 仓库 |
|---|---|
| Expo | https://github.com/expo/expo |
| React Native | https://github.com/facebook/react-native |
| React Native Web | https://github.com/necolas/react-native-web |
| Taro | https://github.com/NervJS/taro |
| Metro | https://github.com/facebook/metro |
| React | https://github.com/facebook/react |
| React Navigation | https://github.com/react-navigation/react-navigation |

### 4.2 相关历史项目及替代方案

调查但不限于：

- Alita：https://github.com/areslabs/alita
- Remax
- Rax
- kbone
- uni-app
- react-reconciler
- 其他 React Native to Mini Program 相关实现

主动搜索 GitHub、npm、技术文章、官方文档、Issues 和 Discussions，寻找已有的相似项目。

不要仅根据 README 判断项目可行性，需要阅读关键源码。

记录各项目的：

- 当前维护状态
- 最新稳定版本
- React 版本兼容性
- License
- 架构设计
- 可复用模块
- 已知限制
- 历史失败或停止维护的原因（如果存在可靠证据）

## 5. 重点调研方向

### 5.1 Expo 的平台扩展机制

深入研究 Expo 如何支持 Web 平台。

回答以下问题：

- Expo CLI 如何识别构建平台？
- Metro 如何解析不同平台的模块？
- `react-native` 如何被解析到 `react-native-web`？
- `.web.tsx`、`.native.tsx` 等平台文件如何工作？
- 是否可以增加 `.weapp.tsx` 平台文件？
- Babel、Metro 和 Expo CLI 分别承担什么职责？
- Expo 是否具有第三方平台扩展机制？
- 是否可以不修改 Expo 源码，增加独立的小程序构建入口？
- Expo Config、Config Plugins、Assets 和环境变量如何复用？
- 是否可以让 Metro 负责 JavaScript 打包，而由其他工具生成 WXML、WXSS 和 JSON？

需要给出真实的源码调用链，包括文件路径、函数名称及模块依赖关系。

### 5.2 React Native Web 源码分析

这是整个调研的重点之一。

研究 React Native Web 如何将 RN API 实现在 Web 平台上。

重点分析：

- View
- Text
- Image
- Pressable
- TextInput
- ScrollView
- FlatList
- StyleSheet
- Platform
- AppRegistry
- UIManager
- Animated
- createElement
- 事件系统
- 布局测量
- Accessibility
- Dimensions
- useWindowDimensions

对于每个模块，判断：

1. 是否依赖 React DOM？
2. 是否依赖 `window` 或 `document`？
3. 是否依赖浏览器 DOM Node？
4. 是否依赖 CSSOM？
5. 是否可以原样复用？
6. 是否可以通过 Shim 复用？
7. 是否必须重新实现？

特别研究：

**React Native Web 是否存在一个足够小的底层抽象层，使得替换该层后，大部分 React Native Web 组件可以继续使用？**

例如：

```text
React Native API
        ↓
React Native Web
        ↓
Host Element / Style / Event Abstraction
        ↓
React DOM
```

如果存在这样的抽象，研究能否将其替换为 Taro 的小程序渲染能力。

不能预先假设 RNW 只需要替换 `createElement` 即可运行。必须通过源码和实验验证。

### 5.3 Taro 渲染架构分析

深入研究 Taro 如何将 React 应用运行在微信小程序中。

重点关注：

- `@tarojs/runtime`
- `@tarojs/react`
- `@tarojs/components`
- `@tarojs/taro`
- `@tarojs/plugin-framework-react`
- `@tarojs/plugin-platform-weapp`
- Taro Compiler
- Taro Webpack / Vite 构建流程（以实际稳定版本为准）

需要理解完整链路：

```text
React Components
       ↓
React Reconciler
       ↓
Taro Runtime
       ↓
Virtual DOM / Node Tree
       ↓
setData
       ↓
WXML Templates
       ↓
WeChat Native Components
```

该链路为待验证的概念模型，应根据真实源码修正。

重点回答：

- Taro 的 React 渲染器如何实现？
- Taro 模拟了哪些 DOM API？
- Taro 如何处理 React Host Component？
- 是否支持 HTML 标签？
- HTML 标签如何映射到微信小程序组件？
- 是否可以注册自定义 Host Component？
- Taro 如何处理 CSS 和动态 Style？
- Taro 如何实现事件冒泡和事件代理？
- Taro 如何处理 ref 和组件实例？
- Taro 的 DOM 模拟层能否独立使用？
- Taro Runtime 是否可以脱离完整 Taro CLI 使用？
- 是否可以将第三方 React 组件库直接运行在 Taro 中？
- Taro 对 React 版本的限制是什么？
- Taro 对微信 Skyline 渲染模式的支持情况如何？

输出真实的渲染流程图和关键源码调用链。

## 6. 候选技术架构

不要预先认定某一种架构是正确的。

至少完整研究以下五种方案。

### 方案 A：React Native Web + Taro Runtime

最大程度复用现有 React Native Web。

```text
Expo Source Code
       ↓
React Native Web
       ↓
Compatibility / DOM Shim
       ↓
Taro Runtime + React Renderer
       ↓
WeChat Mini Program
```

研究：

- 是否可以将 RNW 生成的 React Host Elements 交给 Taro Renderer？
- 是否可以利用 Taro 的模拟 DOM？
- RNW 对真实浏览器 API 的依赖是否可以被兼容？
- 是否可以保持 RNW 原有 StyleSheet 实现？
- 是否需要替换 React DOM 相关模块？
- 能否避免修改 RNW 源码？

重点判断这条路线是否能够显著减少 RN API 兼容层的开发成本。

### 方案 B：Fork React Native Web

基于 RNW 源码实现新的平台。

```text
React Native Web Fork
       ↓
Replace DOM-specific Modules
       ↓
Taro Host Components
       ↓
WeChat Mini Program
```

分析：

- 需要修改多少文件？
- 哪些模块可以直接保留？
- 是否可以通过小型 Patch Set 实现？
- 是否可以持续同步上游 RNW 更新？
- Fork 的长期维护成本是多少？

尽可能量化需要修改的模块、文件和代码量。

### 方案 C：独立 react-native-weapp 兼容层

参考 RNW 的 API 设计，但不直接依赖 RNW 的 DOM 渲染实现。

```text
Expo Source Code
       ↓
react-native-weapp
       ↓
Taro Components
       ↓
Taro Runtime
       ↓
WeChat Mini Program
```

构建时：

```text
react-native → react-native-weapp
```

实现 RN API 到 Taro 组件的映射。

分析：

- 基础组件实现成本
- StyleSheet 兼容性
- 第三方 RN 组件兼容性
- API 覆盖率
- 是否能够抽取并复用 RNW 的纯 JavaScript 模块
- 长期维护成本

### 方案 D：自定义 React Native 小程序 Renderer

不使用完整 Taro React 渲染器。

```text
Expo Source Code
       ↓
React Native Compatibility Layer
       ↓
Custom React Reconciler
       ↓
WeChat Mini Program Runtime
```

研究：

- 是否可以复用 Taro 的模板生成和 setData 机制？
- 是否值得直接实现 React Reconciler？
- 是否可以获得更好的性能及更接近 RN 的组件语义？
- 与 Taro 相比需要新增多少基础设施？

该方案主要作为架构上限及长期技术路线的对照。

### 方案 E：编译期转换

使用 Babel、SWC 或其他 AST 工具将 RN 组件和 API 转换为小程序兼容实现。

例如：

```text
RN Source
    ↓
AST Transformer
    ↓
Taro-compatible Source
    ↓
Taro Compiler
    ↓
WeChat Mini Program
```

分析：

- 是否可以减少运行时兼容层？
- 是否支持动态组件、Hooks、高阶组件、第三方依赖？
- 是否会破坏 React 语义？
- 是否适用于完整 Expo 项目？
- 是否可以与 Runtime Adapter 混合使用？

### 6.6 其他方案

如果调研发现比上述五种方案更合理的技术路径，应主动提出并验证。

## 7. React Native API 兼容性

建立完整兼容性矩阵。

至少覆盖以下 API：

### 基础组件

- View
- Text
- Image
- ImageBackground
- Pressable
- TouchableOpacity
- TouchableHighlight
- TextInput
- ScrollView
- FlatList
- SectionList
- Modal
- Switch
- ActivityIndicator
- KeyboardAvoidingView
- RefreshControl

### 样式和布局

- StyleSheet.create
- StyleSheet.flatten
- Flexbox
- 默认 flexDirection
- 数字尺寸单位
- 百分比尺寸
- Position
- Transform
- Shadow
- Border
- Text inheritance
- PixelRatio
- Safe Area
- onLayout
- measure
- measureInWindow

注意 RN 与 CSS 默认布局行为的差异，不应只实现属性名称映射。

### 事件和交互

- onPress
- onLongPress
- onPressIn
- onPressOut
- onChangeText
- onScroll
- Touch events
- Responder System
- Gesture handling
- Ref forwarding
- Imperative handles

### 系统 API

- Platform
- AppState
- Dimensions
- useWindowDimensions
- Linking
- Keyboard
- BackHandler
- Appearance
- AccessibilityInfo

### 高级能力

- Animated
- Reanimated
- Gesture Handler
- react-native-svg
- react-native-screens
- react-native-safe-area-context
- NativeWind

对于每一项输出：

| API | RNW 实现方式 | 微信等价能力 | 可复用程度 | 适配复杂度 | 语义差异 | MVP 优先级 |
|---|---|---|---|---|---|---|

兼容性状态使用：

- Full
- Partial
- Shim Required
- Rewrite Required
- Unsupported
- Unverified

未经验证的能力不得标记为 Full。

## 8. Expo SDK 兼容层

研究 Expo Modules 的平台机制，以及如何实现微信小程序版本。

重点研究：

- `expo-modules-core`
- `requireNativeModule`
- `requireOptionalNativeModule`
- `requireNativeViewManager`
- Web Module Registration
- Event Emitter
- Native Module Resolution

尤其关注是否可以利用 Expo 已有的 Web Module 抽象注册微信小程序实现，而不是逐个 Fork Expo SDK。

例如：

```ts
import * as Location from 'expo-location';

await Location.getCurrentPositionAsync();
```

微信小程序平台最终调用：

```ts
wx.getLocation();
```

优先调研：

| Expo Module | 微信小程序候选能力 |
|---|---|
| expo-location | getLocation |
| expo-image-picker | chooseMedia |
| expo-camera | camera component |
| expo-file-system | FileSystemManager |
| expo-clipboard | Clipboard API |
| expo-haptics | Vibration API |
| expo-device | Device API |
| expo-network | Network API |
| expo-audio | Audio API |
| expo-video | Video component |
| expo-font | loadFontFace |
| expo-asset | Package / Remote Assets |
| expo-image | Image component |
| expo-secure-store | Storage / 安全能力替代方案 |
| expo-notifications | Subscription Messages |
| expo-splash-screen | Mini Program lifecycle |
| expo-constants | Build / Runtime configuration |

注意：上述仅为候选映射，并不代表 API 语义完全等价。

对于不能等价实现的 API，需要明确：

- 功能差异
- 权限差异
- 安全性差异
- 生命周期差异
- 用户授权限制
- 是否应该显式标记为 Unsupported

特别注意不能将普通小程序 Storage 宣称为 SecureStore 的等价实现。

## 9. Expo Router 兼容性

研究如何保留 Expo Router 的文件路由体系。

例如：

```text
app/
├── _layout.tsx
├── index.tsx
├── login.tsx
├── settings.tsx
├── (tabs)/
└── product/
    └── [id].tsx
```

至少对比以下三种模式。

### 模式 A：编译期生成微信原生页面

扫描 Expo Router 文件结构，生成：

- app.json
- 页面入口
- 页面配置
- TabBar 配置
- 分包配置

路由操作映射到：

- wx.navigateTo
- wx.redirectTo
- wx.navigateBack
- wx.switchTab
- wx.reLaunch

### 模式 B：单页面 React 路由

在一个微信小程序页面中运行 React 导航体系，由 React 管理应用内部的页面切换。

分析是否可以直接复用 Expo Router / React Navigation 的部分实现。

### 模式 C：混合路由

主要页面采用微信原生页面栈，部分嵌套路由使用 React 内部导航。

需要研究：

- Stack
- Tabs
- Nested Layout
- Dynamic Routes
- Route Groups
- Link
- Redirect
- Deep Linking
- useRouter
- useLocalSearchParams
- Navigation Context
- React Context 跨页面共享
- 页面生命周期
- 返回行为
- 页面栈限制
- 分享路径
- 冷启动
- 小程序分包

评估三种模式的兼容性、性能、用户体验和实现成本。

## 10. 微信小程序运行环境限制

研究微信小程序与浏览器、React Native JS Runtime 的差异。

包括：

- JavaScript Runtime
- Global Objects
- ES Module / CommonJS
- DOM
- CSSOM
- Fetch
- XMLHttpRequest
- WebSocket
- URL
- URLSearchParams
- TextEncoder / TextDecoder
- Buffer
- Blob
- File
- AbortController
- Timers
- Storage
- Crypto
- Dynamic Import
- Dynamic Code Execution
- Worker
- WASM
- npm Dependencies
- Package Size
- Subpackages
- setData Payload
- Rendering Performance

所有具体平台限制和数值必须依据当前微信官方文档及实测结果，不要使用过时的假设。

研究以下第三方纯 JS 库的兼容性：

- Zustand
- Redux Toolkit
- TanStack Query
- Axios
- Zod
- React Hook Form
- 常见 AI Streaming SDK
- SSE / Stream Processing

输出所需的 Polyfill / Shim 清单。

## 11. 微信原生能力

必须证明该架构不依赖 WebView，并且能够直接调用：

```ts
wx.login();
wx.requestPayment();
wx.getLocation();
wx.scanCode();
wx.chooseMedia();
wx.requestSubscribeMessage();
```

研究如何提供微信专有能力，同时不影响其他 Expo 平台。

例如：

```ts
import { Platform } from 'react-native';

if (Platform.OS === 'weapp') {
  // WeChat-specific functionality
}
```

同时研究增加 `Platform.OS = 'weapp'` 所需的：

- TypeScript 类型扩展
- Platform.select
- 平台文件解析
- 第三方库平台判断
- 默认平台回退逻辑

不应简单地将所有小程序环境伪装成 Web，否则可能触发第三方依赖中的浏览器专属代码。

## 12. 构建工具链设计

比较至少三种构建方式。

### 方式 A

保留 Expo Metro 构建前三个平台，Taro 独立构建微信小程序。

### 方式 B

使用 Metro 作为所有平台的 JavaScript Bundler，额外实现微信小程序构建插件。

### 方式 C

使用独立 Expo WeApp CLI，内部协调 Metro、Babel、Taro Compiler 或其他工具。

分析：

- 是否需要独立 Taro Project
- 是否支持 Monorepo
- 是否支持 npm、pnpm、Yarn
- React 单实例管理
- Metro / Taro 模块解析一致性
- Babel 配置复用
- TypeScript 配置复用
- 静态资源处理
- 字体处理
- 环境变量
- Source Map
- Tree Shaking
- Fast Refresh
- Watch Mode
- 微信开发者工具集成
- CI/CD
- 分包
- 生产构建

重点研究如何在不修改已有 Expo 项目结构的前提下生成完整的小程序产物。

## 13. Proof of Concept 实验

调研不能仅停留在理论层面。

必须创建最小实验工程，对关键技术假设进行验证。

### Experiment 01：标准 Taro React Baseline

建立可以编译运行的标准 Taro React 小程序，作为后续实验的对照组。

### Experiment 02：RNW + Taro 直接兼容

尝试将 `react-native-web` 组件直接交给 Taro React Renderer。

验证：

- View
- Text
- StyleSheet
- useState
- 事件响应

记录完整报错及依赖调用链。

即使失败，也要记录准确的失败原因。

### Experiment 03：RNW 最小 Patch

在 Experiment 02 的基础上，尝试替换最少的 DOM 相关模块。

评估是否能够通过 Alias、Shim 或 Patch 实现运行。

记录修改文件数、代码量和新增依赖。

### Experiment 04：独立 RN Adapter

实现最小的 `react-native-weapp`：

- View
- Text
- Pressable
- StyleSheet
- Platform

要求以下源码不修改 import，即可通过不同构建目标运行：

```tsx
import { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
} from 'react-native';

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <View style={styles.container}>
      <Text>Count: {count}</Text>

      <Pressable
        style={styles.button}
        onPress={() => setCount(count + 1)}
      >
        <Text>Increment</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    padding: 16,
    backgroundColor: '#eeeeee',
    borderRadius: 8,
  },
});
```

### Experiment 05：Expo Module Adapter

选择一个简单模块和一个复杂模块。

例如：

- expo-clipboard
- expo-location

尝试通过 Expo Module 注册机制或构建 Alias 实现微信原生 API 调用。

### Experiment 06：Expo Router

实现：

- 首页
- 详情页
- 动态参数
- 页面返回
- Layout Context

分别验证原生页面路由和单页面路由方案。

### Experiment 07：真实业务组件

测试：

- 表单
- 滚动列表
- 图片加载
- 异步请求
- Zustand 状态管理
- TanStack Query
- 原生 API 调用

### Experiment 08：性能基准测试

在相同环境下对比：

- 原生微信小程序
- 标准 Taro
- RNW + Taro
- RN Adapter + Taro

测试指标：

- JavaScript Bundle Size
- 小程序包体积
- Cold Start
- First Render
- State Update
- List Rendering
- setData 次数
- setData Payload Size
- 内存使用

应区分开发构建和生产构建。

如果无法使用微信开发者工具或真机测试，需要明确记录阻塞原因。不能将静态构建成功视为真机运行成功。

## 14. 架构决策标准

对候选方案进行综合评分。

| 评估维度 | 权重 |
|---|---:|
| RN API 兼容性 | 20% |
| 现有代码复用率 | 15% |
| 长期维护成本 | 15% |
| Expo SDK 兼容性 | 10% |
| Expo Router 兼容性 | 10% |
| 初始开发成本 | 10% |
| 运行时性能 | 10% |
| 构建工具链体验 | 5% |
| 上游版本升级能力 | 5% |

评分使用 1–5 分制，每项评分必须附带证据、假设或实验结果。

如果数据不足，标记为 Unverified，并说明其对最终推荐的影响。

不要因为某种方案理论上最优雅就优先推荐。

优先考虑真实可维护性。

## 15. 预期交付物

建议在独立调研分支或目录中生成以下文件：

```text
expo-weapp-research/
├── README.md
├── docs/
│   ├── executive-summary.md
│   ├── expo-internals.md
│   ├── rnw-internals.md
│   ├── taro-internals.md
│   ├── source-code-trace.md
│   ├── architecture-options.md
│   ├── compatibility-matrix.md
│   ├── expo-sdk-adaptation.md
│   ├── expo-router-adaptation.md
│   ├── wechat-runtime-limits.md
│   ├── build-toolchain.md
│   ├── performance-benchmark.md
│   ├── risks-and-blockers.md
│   ├── architecture-decision.md
│   └── implementation-roadmap.md
├── experiments/
│   ├── 01-taro-baseline/
│   ├── 02-rnw-taro/
│   ├── 03-rnw-patch/
│   ├── 04-rn-adapter/
│   ├── 05-expo-module/
│   ├── 06-expo-router/
│   ├── 07-business-components/
│   └── 08-benchmark/
└── references/
    ├── repositories.md
    ├── versions.md
    └── licenses.md
```

每个实验应包含：

- 实验目标
- 技术假设
- 环境和依赖版本
- 可复现运行命令
- 实验源码
- 实验结果
- 已知问题
- 原始错误日志
- 结论

源码引用应尽可能包含仓库名称、Commit SHA、文件路径、函数名称和永久链接。

## 16. 最终必须回答的问题

1. Expo 项目能否增加微信小程序作为原生构建目标？
2. React Native Web 是否可以直接或部分运行在 Taro Runtime 中？
3. RNW 是否存在可替换的底层渲染抽象？
4. Taro 的 React Renderer 是否可以复用到 RN 生态？
5. 最少需要实现哪些兼容模块？
6. 是否有必要 Fork React Native Web？
7. 是否有必要 Fork Expo？
8. 是否有必要修改 Metro？
9. Expo SDK 能否通过统一机制注册小程序平台实现？
10. Expo Router 应如何适配微信原生路由？
11. 哪些第三方 RN 库可以直接复用？
12. 哪些能力无法实现或无法等价实现？
13. 哪种技术架构最适合 MVP？
14. 哪种技术架构最适合长期维护？
15. MVP 的工程量、主要风险和依赖条件是什么？

## 17. 验收标准

调研完成后，至少应具备：

- 一份有源码证据支撑的技术架构报告。
- 一份完整的候选方案对比。
- 一份 RN API 和 Expo SDK 兼容性矩阵。
- 可复现的最小 PoC 实验。
- 对关键失败路径的解释。
- 一份推荐架构及 ADR。
- 一份分阶段实施 Roadmap。
- 对无法完成的实验和未验证假设的明确记录。

理想 PoC 验收结果：

同一份 RN 页面源码，在不修改业务组件 import 的情况下，能够构建到 Expo Web 和微信小程序，并且小程序侧直接执行至少一个微信原生 API。

## 18. 给 Codex 的执行要求

你是一名资深 React、React Native、Expo、编译器及跨平台运行时工程师。

请主动进行完整技术调研、源码分析和必要的 PoC 实验。

执行顺序：

1. 阅读当前项目结构（如果存在）。
2. 获取上游开源项目源码。
3. 锁定并记录依赖版本。
4. 分析关键源码与调用链。
5. 建立候选架构。
6. 实现最小实验。
7. 对实验结果进行比较。
8. 输出架构决策和技术报告。

不要直接开始大规模开发正式框架。

不要为了证明某种架构可行而忽略失败结果。

不要凭 API 名称猜测实现机制。

严格区分：

- 已验证事实
- 实验结果
- 源码推断
- 理论可行性
- 尚未验证的假设

不要修改现有业务代码，不要破坏现有 Expo 构建流程。所有实验应在隔离目录中进行。

本阶段的最终目标是找到经过验证的最佳技术路径，而不是强行实现所有 React Native API。

优先寻找能够最大程度复用 React Native Web 和 Taro 的方案。如果发现该路线存在不可接受的架构限制，再考虑独立兼容层或者自定义 Renderer。

请使用中文撰写技术报告，保留英文技术术语、源码标识符及代码注释。