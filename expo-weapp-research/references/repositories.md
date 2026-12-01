# 上游与相关实现

| 项目 | 维护与架构证据 | 可复用与边界 |
|---|---|---|
| Expo | SDK 58 活跃发布。CLI、Metro 配置、Modules 和入口分层。 [源码](https://github.com/expo/expo/tree/sdk-58/packages) | Config、环境变量、TS 和现有 Metro 构建。小程序缺专属宿主和构建产物 |
| React Native | 0.88 活跃系列。JS props、Yoga 布局、native renderer 和原生模块。 [源码](https://github.com/react/react-native/tree/v0.88.1/packages/react-native) | API 与测试语义，native renderer 和 JSI 模块需要宿主级能力 |
| RNW | 0.21 系列发布，React DOM / CSS 转译。 [源码](https://github.com/necolas/react-native-web/tree/0.21.4/packages/react-native-web/src) | StyleSheet 思路、JS 可拆单元。布局、事件和样式与浏览器耦合 |
| Taro | 4.3.3 活跃发布。多端 compiler、React renderer、runtime。 [发布](https://github.com/NervJS/taro/releases/tag/v4.3.3) | 小程序宿主、编译、事件与页面生命周期，React 18 约束影响 Expo 共享源码 |
| Metro | 有近期发布，resolver 与 bundler 可独立使用。 [resolver](https://github.com/react/metro/tree/v0.88.1/packages/metro-resolver) | 扩平台解析和 JavaScript 输出，缺小程序视图层产物 |
| React / react-reconciler | React 活跃，reconciler 为实验性独立包。 [HostConfig 文档](https://github.com/react/react/tree/main/packages/react-reconciler) | React tree 与 hooks 可复用，renderer 必须版本配对并实现 host config |
| React Navigation | 7.x 持续发布，core、routers、native-stack 分包。 [源码](https://github.com/react-navigation/react-navigation/tree/main/packages) | JS router 算法，native stack 依赖 RN views/screens，Web 路由与浏览器环境耦合 |
| Alita | 2.6.0 为最后一个可见 release。RN 编译转换工具。 [源码](https://github.com/areslabs/alita) · [发布](https://github.com/areslabs/alita/releases) | RN 到小程序的同类工程佐证，现代 React 和 Expo SDK 的源码兼容待验证，停更原因无可靠证据 |
| Remax | 2024-03-07 被归档，React renderer 方案。 [仓库](https://github.com/remaxjs/remax) | 渲染及模板设计参照，归档原因、当前 React 版本兼容待核实 |
| Rax | 1.2.2 为最后一个可见 release，独立框架和 driver。 [源码](https://github.com/alibaba/rax/tree/master/packages) | 驱动设计参照，业务要接入 Rax 语义，维护动机无可靠证据 |
| kbone | 腾讯微信 Web 同构方案，packages 区分渲染模拟与 Webpack 插件。 [源码](https://github.com/Tencent/kbone/tree/develop/packages) | DOM 模拟补齐思路，真实 CSSOM 和 RNW 事件语义需跑探针 |
| uni-app | Vue 跨平台和编译工具链，面向多目标。 [源码](https://github.com/dcloudio/uni-app/tree/uni-app-v3/packages) | 宿主差异与资源工具参考，JSX/React 兼容生态不同 |
| duxui | Taro 生态跨 RN、小程序 UI，重用自己组件 API。 [维护者文档](https://duxapp.cn/docs/duxui/start/) | 同源 UI 可行性的旁证，面向原生 RN import 与 Expo SDK 的范围不同 |

核心与历史项目的版本来源详见 [版本表](versions.md)。GitHub 和 npm 部分发布接口可读。微信官方域、部分 tag 的源码与历史 issue 查询结果有限，缺少可复核材料时保留 Unverified。
