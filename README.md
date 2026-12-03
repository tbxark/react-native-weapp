# react-native-weapp

将 React Native（0.88 API）与 Expo 应用编译成真正的微信小程序工程，并可同时生成浏览器预览。

业务页面沿用 `import { View, Text } from 'react-native'`，CLI 在小程序构建中将这些导入解析到微信实现。不是 WebView 套壳：自定义 `react-reconciler` 渲染器把节点树通过 `setData` 增量同步到 WXML。

## 特性

- **沿用 RN 代码**：`View`、`Text`、`Image`、`TextInput`、`ScrollView`、`FlatList`、`Animated` 等核心组件和常用 API，见[组件兼容范围](docs/components.md)。
- **Expo 集成**：常见 Expo / RN 生态包自动替换为小程序实现（[shim 列表](docs/shims.md)），并支持 [Expo Router](docs/expo-router.md) 文件路由。`expo-clipboard` 支持微信纯文本读写；`expo-location` 提供前台权限和定位，需显式配置隐私声明。`expo-image-picker` 映射微信系统拍摄/相册选择器，权限不再固定 granted；`expo-camera` 提供受限嵌入式预览、原始拍照和有时限录像（真机未验证）。非等价能力（如敏感剪贴板保护、后台定位、相册读权限和精确压缩）及这些 API 的 Web 预览会报错。
- **生态能力边界**：`expo-media-library/legacy` 支持显式 write-only 权限与微信本地图片/mp4 保存（真机未验证）；SDK 58 根入口 Asset/Album/Query、系统跨应用分享、浏览器认证和 Expo 推送不具备等价能力，已登记 shim 并明确报错，见[兼容差距](docs/shims.md)。
- **音视频播放**：旧 `expo-av` 的 `Audio.Sound` 使用 InnerAudioContext，`Video` 与 `expo-video` 的 `VideoView` 使用真实 video 宿主；Web 视频使用 HTML video。状态由媒体事件确认，录音、后台播放、DRM、系统音频策略和 Web 音频不支持，微信真机未验证，见[音视频约束](docs/shims.md#音视频播放)。
- **微信原生按钮与登录**：`react-native-weapp/wx` 提供 `WeappButton`、`login`、`checkSession`，见[使用指南与验证边界](docs/wx-api-verification.md#weappbutton)；凭据换取须走自己的服务端，Web 不模拟授权，真机授权未验证。
- **微信原生组件**：`WeappNative` 提供地图、视频、网页容器的静态宿主，受微信域名、权限和层级约束；地图与网页在 Web 仅显示占位，微信真机未验证，见[使用说明](docs/components.md#weappnative)。
- **微信分享与业务能力**：页面定义期按配置开启分享 hooks，封装模板订阅、支付、更新管理器与启动场景；保留原生拒绝/取消，Web 明确不可用，真实流程未验证，见[能力边界](docs/weapp-native-capabilities.md)。
- **构建期处理**：资源哈希、字体内联、环境变量与常量注入、可选[图片压缩](docs/image-optimization.md)；生成[缺失导出报告与独立应用频率汇总](docs/open-source-compatibility-report.md)，区分可构建与系统能力可用。
- **浏览器预览**：同一份代码可生成[兼容层 Web 预览](docs/web-preview.md)（并非 React Native Web）。
- **实验性渲染优化**：默认关闭的[静态岛](docs/static-islands.md)与可选 [React Compiler](docs/expo-integration.md#2-配置共享页面)。

## Expo 兼容差距

| 包 | 支持与主要差距 |
| --- | --- |
| `expo-clipboard` | 微信纯文本读写；HTML、图片、敏感保护和 Web 操作不可用。 |
| `expo-location` | 前台定位与权限；后台定位、地理编码和 Web 操作不可用。 |
| `expo-camera` | 受限原生相机预览与拍摄；扫描、图像处理和 Web 相机不可用。 |
| `expo-image-picker` | 微信系统图片/视频选择；相册读权限、编辑及精确压缩不可用。 |
| `expo-av` | 音频和视频播放；录音、后台音频和 Web 音频不可用。 |
| `expo-video` | 页面内原生视频及 Web HTML 视频；微信端不支持跨 segment，DRM、缓存和画中画不可用。 |
| `expo-sharing` | 系统跨应用分享和接收分享不可用，不以微信转发冒充。 |
| `expo-web-browser` | 系统浏览器与认证会话不可用。 |
| `expo-media-library` | 根入口无法枚举媒体；`expo-media-library/legacy` 仅支持显式写权限和保存本地图片/mp4。 |
| `expo-notifications` | Expo 推送、系统通知和调度不可用；微信模板订阅须使用独立原生接口。 |

完整限制及微信真机未验证范围见 [shim 兼容表](docs/shims.md)。

## 快速开始

需要 pnpm 12.25.1、Node `^20.19.0 || >=22.12.0`，React 固定为 19.3.0。

```sh
pnpm install --frozen-lockfile
pnpm run build:example   # 生成 dist-weapp/
```

在微信开发者工具中导入 `dist-weapp/`。更多示例见[快速开始](docs/getting-started.md)。

### 在自己的项目中使用

在项目根目录创建 `weapp.config.mjs`：

```js
export default {
  pages: {
    'pages/index/index': './src/screens/Home.tsx',
  },
  window: { navigationBarTitleText: '我的应用' },
};
```

然后运行 `npx --no-install react-native-weapp`，导入生成的 `dist-weapp/`。安装方式、全部配置项和 Expo Router 用法见[在 Expo 项目中集成](docs/expo-integration.md)。

## 文档

完整目录见 [docs/README.md](docs/README.md)。

| 主题 | 文档 |
| --- | --- |
| 快速开始、示例与 Showcase | [docs/getting-started.md](docs/getting-started.md) |
| 在 Expo 项目中集成与配置 | [docs/expo-integration.md](docs/expo-integration.md) |
| Expo Router | [docs/expo-router.md](docs/expo-router.md) |
| 组件兼容范围 | [docs/components.md](docs/components.md) |
| Expo 生态包 shim | [docs/shims.md](docs/shims.md) |
| 图片优化与包体积 | [docs/image-optimization.md](docs/image-optimization.md) |
| 浏览器预览构建 | [docs/web-preview.md](docs/web-preview.md) |
| 实验性静态岛 | [docs/static-islands.md](docs/static-islands.md) |
| 微信原生按钮、登录与点击授权 | [使用指南与验证边界](docs/wx-api-verification.md#weappbutton) |
| 页面分享、订阅消息、支付、更新与场景 | [docs/weapp-native-capabilities.md](docs/weapp-native-capabilities.md) |
| 微信 API 验证记录 | [docs/wx-api-verification.md](docs/wx-api-verification.md) |

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `src/` | 保持现有入口、子路径与 CLI 的门面 |
| `packages/host-spec`、`runtime`、`components` | 宿主规范、渲染运行时与 RN 组件/API |
| `packages/cli`、`shims`、`web` | 构建管线、Expo 适配与 Web 渲染器 |
| `types/` | 手写的公开类型声明 |
| `examples/` | 看板、组件 Showcase 与 Expo 集成示例 |
| `test/` | 单元与集成测试 |
| `docs/` | 项目文档 |

## 开发

```sh
pnpm run build       # 编译各包及门面
pnpm test            # 构建并运行全部测试
pnpm run typecheck   # 严格类型检查
pnpm run lint        # Oxlint 正确性检查
pnpm run fmt:check   # Oxfmt 格式检查（pnpm run fmt 自动修复）
```

提交约定、代码风格与测试细节见 [AGENTS.md](AGENTS.md)。

## 已知限制

- 微信开发者工具验证仅覆盖 iOS 模拟器，真机和 Android 尚未系统验证。
- 构建成功不代表模块行为与 Expo 原生实现一致，请对照 [shim 表](docs/shims.md)检查每项能力。
- 暂不支持微信分包。

## 许可证

[MIT](LICENSE)
