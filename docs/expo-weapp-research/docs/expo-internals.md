# Expo 平台扩展与 Metro

Expo SDK 58 CLI 的 `expoExport` 读取 `--platform` 参数。导出准备阶段结合 Expo config 的 `platforms` 与平台 bundler。Web、iOS 和 Android 有各自的入口和运行时假设，SDK 58 另有对部分 out-of-tree RN 平台的实验支持。已安装的 `expo-modules-autolinking/src/platforms/index.ts` 中，`getSupportPackageForPlatform` 按已有定义选择宿主支持包。任意新增字符串仍需要补齐 CLI 入口、宿主包、启动与产物协议。 [CLI 源码](https://github.com/expo/expo/blob/sdk-58/packages/%40expo/cli/src/export/index.ts) · [配置文档](https://docs.expo.dev/versions/latest/config/app/) · [Expo Modules 平台扩展](https://docs.expo.dev/modules/additional-platform-support/)

`withMetroMultiPlatformAsync` 安装 `withExtendedResolver`。其 Web alias 将 `react-native`、`react-native/index` 指向 RNW，并处理 asset-registry。Metro resolver 在给定平台与每个 source extension 下查找平台文件，例如 `Widget.web.tsx`，启用 `preferNativePlatform` 时可尝试 `Widget.native.tsx`，然后回退 `Widget.tsx`。包的 exports 条件可先于普通文件解析。把 `weapp` 传给 Metro 或显式配置 Webpack `.weapp.tsx` 后缀均可建立这一约定。PoC 在 Webpack 把 `.weapp.*` 放在通用扩展名前，Expo Web 产物经交互测试使用默认文件。 [Expo resolver](https://github.com/expo/expo/blob/sdk-58/packages/%40expo/cli/src/start/server/metro/withMetroMultiPlatform.ts) · [Metro resolver](https://github.com/react/metro/blob/v0.87.1/packages/metro-resolver/src/resolve.js) · [Metro 文件解析](https://metrobundler.dev/docs/resolution/)

| 工具 | 职责 |
|---|---|
| Expo CLI 与 Config | 解析入口、平台、生产模式、静态资源和环境配置，调度 bundler 与导出 |
| Metro | 构建依赖图、解析平台与包 exports、执行 transformer、序列化 bundle |
| Babel | 按 caller 信息转换 JSX/TS、跟踪 React Refresh 及按平台内联符号，Web 还可将 RN import 优化为 RNW 子路径 |
| Taro 编译器 | 微信 Page 和 App 入口、WXML、WXSS、JSON、宿主模板、组件注册和构建目标 |

独立入口可以读取 `@expo/config` 的 `getConfig`，映射名称、版本、图标和小程序可公开的环境变量。Config Plugins 的 iOS/Android mods 针对 native 工程，微信的 `app.json`、隐私声明、分包和 WXML 由独立构建协定管理。Expo asset registry 的数字资源 ID 需要生成微信资源映射，远程资源另外验证协议、域名和分包。Expo 的 `EXPO_PUBLIC_*` 经过 Babel 静态内联，小程序侧使用公开变量白名单可以保持相同业务约定。 [Babel preset 源码](https://github.com/expo/expo/blob/sdk-58/packages/babel-preset-expo/src/index.ts) · [Expo 环境变量](https://docs.expo.dev/guides/environment-variables/) · [Config Plugins](https://docs.expo.dev/config-plugins/introduction/)

Metro 可以承担纯 JS 模块图和输出，同时由外层构建器生成宿主文件。此方案还需要协调每页 entry、动态 import、模块注册、模板能力清单、分包和 sourcemap。SDK 58 已安装版本的 `@expo/metro@58.0.0` 使用 Metro 0.87.x 依赖树，研究最新 Metro release 与 Expo 运行版本需要分别记录。
