# Taro 小程序渲染

发布版 4.3.3 的 `@tarojs/react` 包依赖 `react-reconciler@0.29.0`、`@tarojs/runtime` 与 `@tarojs/shared`，React peer 为 `^18`。模板给 React 项目安装独立的 Taro renderer 和 React 18。Expo 58 组合的 React 19.3 只能在另一依赖图使用。若业务使用 React 19 特性，Taro 目标要等待兼容 renderer 或明确约束共享入口。 [renderer manifest](https://github.com/NervJS/taro/blob/v4.3.3/packages/taro-react/package.json) · [Taro CLI 模板](https://github.com/NervJS/taro/blob/v4.3.3/packages/taro-cli/templates/default/package.json.tmpl)

| 组件 | 职责 |
|---|---|
| `@tarojs/react` | React HostConfig 创建 Taro DOM 节点，操作挂载、移动和属性更新 |
| `@tarojs/runtime` | Taro DOM 与 BOM 子集、节点 registry、事件监听与派发、页面生命周期、WXML 数据 |
| `@tarojs/components` | 向业务声明内置跨端组件及 props 类型，小程序编译目标提供对应宿主 |
| `@tarojs/taro` | 对外 API、路由 hooks 与调用方式，目标平台注入 API 实现 |
| `@tarojs/plugin-framework-react` | 编译入口和生命周期的 React 注入、选择 renderer |
| `@tarojs/plugin-platform-weapp` | 微信目标组件能力、文件后缀、模板生成和 API 注入 |
| Webpack5 / Vite runner | 依赖收集、转译、资产、构建插件，PoC 使用官方模板同样支持的 Webpack5 |

`createInstance` 用 Taro `document.createElement`，文本节点用 `createTextNode`。节点支持插入移除、属性、`dataset`、`classList`、style 与监听。`setAttribute` 等路径进入批量更新，`hydrate` 序列化节点，而 `TaroRootElement.performUpdate` 将短字段和数据路径提交给 Page 或 CustomWrapper 的 `setData`。事件在模板响应微信 `bindtap` 等事件后由 runtime 找到节点并传播，React 中的 tap 接在 `onClick`。Ref 默认得到 Taro 模拟节点，实际视图测量需微信 selector query。 [reconciler](https://github.com/NervJS/taro/blob/v4.3.3/packages/taro-react/src/reconciler.ts) · [element](https://github.com/NervJS/taro/blob/v4.3.3/packages/taro-runtime/src/dom/element.ts) · [更新实现 main](https://github.com/NervJS/taro/blob/main/packages/taro-runtime/src/dom/root.ts) · [事件和 ref](https://docs.taro.zone/docs/react-overall)

CSS 静态文件由 runner 编译到 WXSS，内联 style 对象由运行时处理。自定义 React component 最终必须落到模板已有的宿主组件，微信自定义组件需要 `usingComponents`、属性/事件与模板注册。HTML 需要启用 HTML 支持并按映射表验证语义，`document.createElement` 能生成一个节点并不足以证明模板提供对应的视图或浏览器 CSS 行为。Taro 模拟层可被 renderer 直接 import。独立复用该层仍要生成启动、页面配置、模板、事件入口，并注入 useMicrotask 等宿主约定。依赖 Browser DOM 的三方 React UI 库需要针对所用的 DOM/CSS 能力测试，纯 Hooks/数据组件适用范围更大。 [渲染 HTML](https://docs.taro.zone/en/docs/html) · [平台插件源码 main](https://github.com/NervJS/taro/tree/main/packages/taro-platform-weapp)

Skyline 由微信配置开启。Taro 文档列出 worklet 及半编译前置条件，普通 WebView 渲染模式的组件行为不能直接外推到 Skyline。本项目生成微信原生页面组件，模拟器运行证据来自默认渲染模式。 [Taro Skyline](https://docs.taro.zone/docs/skyline)
