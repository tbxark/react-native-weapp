# 版本与证据

调研日期为 2026-12-01。版本渠道可能存在差异，表中注明 npm、release 或安装证据。

| 项目 | 稳定版本证据 | PoC 版本 / React 关系 |
|---|---|---|
| Expo | [npm latest 58.1.0](https://registry.npmjs.org/expo/latest)、[SDK 58 发布](https://expo.dev/changelog/sdk-58) | Expo 58.1.0、CLI 58.1.22、React 19.3.0 由 [SDK 58 依赖表](https://github.com/expo/expo/blob/sdk-58/packages/expo/bundledNativeModules.json) 指定 |
| React Native | [npm latest 0.88.1](https://registry.npmjs.org/react-native/latest)，[c30b7f86850d47422637a64c70508e7411dbd8ea](https://github.com/react/react-native/commit/c30b7f86850d47422637a64c70508e7411dbd8ea) | 0.88.1，React 19.3.0 |
| React Native Web | [0.21.4 源码与 npm 包](https://github.com/necolas/react-native-web/tree/0.21.4/packages/react-native-web) | 0.21.4，React / React DOM ^18 或 ^19 |
| Taro | [release v4.3.3，38aca97](https://github.com/NervJS/taro/releases/tag/v4.3.3) | 工程直接依赖统一为 4.3.3，React 18.3.1、Reconciler 0.29.0 |
| Metro | [GitHub release 0.88.1](https://github.com/react/metro/releases/tag/v0.88.1) | Expo 58 使用 @expo/metro 58.0.0，安装图里 Metro 有 0.87.1 与 0.87.3，Metro 对业务 React 无 renderer peer |
| React | [npm latest 19.3.1](https://registry.npmjs.org/react/latest)，[61aa00df822d0eb76d0362eb8b6fdd3527693efe](https://github.com/react/react/commit/61aa00df822d0eb76d0362eb8b6fdd3527693efe) | Expo 与独立 renderer 为 19.3.0，Taro 为 18.3.1 |
| React Navigation | [core 7.25.0、native-stack 7.21.1](https://github.com/react-navigation/react-navigation/releases) | 仅源码分析，React 兼容取决于具体包，Expo Router 58 已有独立导航代码 |
| Expo Router | [SDK 58 bundled modules](https://github.com/expo/expo/blob/sdk-58/packages/expo/bundledNativeModules.json) | 本地安装观察到 58.0.33，React 使用 Expo SDK 组合 |
| react-reconciler | [React 仓库](https://github.com/react/react/tree/main/packages/react-reconciler) | Taro 0.29.0 / React 18，独立对照 0.34.0 / React 19.3 |
| Alita | [GitHub release 2.6.0](https://github.com/areslabs/alita/releases) | 历史项目，现代 React 版本未验证 |
| Remax | [GitHub release 2.15.14](https://github.com/remaxjs/remax/releases) | 已归档，现代 React 版本未验证 |
| Rax | [GitHub release 1.2.2](https://github.com/alibaba/rax/releases) | Rax 自身 API 与 renderer，React 版本不可直接类比 |
| kbone | [miniprogram-render 2.2.29 源码 manifest](https://github.com/Tencent/kbone/blob/develop/packages/miniprogram-render/package.json) | npm 最新状态未核实，Web adapter |
| uni-app | [dcloudio/uni-app](https://github.com/dcloudio/uni-app)，发行跟随工具链和平台 | Vue，自身框架版本需与工具链一起核实 |

Expo 与对照构建分别提供 pnpm lockfile。Taro manifest 的直接依赖已固定，联网安装成功后才能生成传递依赖 lockfile。业务实验直接依赖 Zustand 5.0.10 与 TanStack Query 5.90.20。Node 为 26.13.1，pnpm 为 12.23.0，微信 DevTools 为 2.02.2609250。
