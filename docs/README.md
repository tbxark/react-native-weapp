# 文档目录

## 使用指南

| 文档 | 内容 |
| --- | --- |
| [快速开始](getting-started.md) | 构建并运行看板、组件示例和 Showcase。 |
| [在 Expo 项目中集成](expo-integration.md) | 安装、`weapp.config.mjs` 配置项、构建输出、Expo 配置与示例工程。 |
| [Expo Router](expo-router.md) | 文件路由扫描、页面路径映射、导航语义和限制。 |
| [浏览器预览构建](web-preview.md) | `web` 配置、Web 路由及与微信端的差异。 |
| [微信页面分享与原生业务能力](weapp-native-capabilities.md) | 分享配置与 hooks、订阅消息、服务端支付边界、更新订阅、启动场景及云开发调研。 |

## 兼容性参考

| 文档 | 内容 |
| --- | --- |
| [组件兼容范围](components.md) | 页面布局、组件与 API、`onLayout`、列表窗口化、`Animated`，原生组件同层限制与 `usingComponents` 接入边界。 |
| [Expo 生态包 shim](shims.md) | 各 Expo / RN 生态包在微信端的映射与已知差距，默认排除列表。 |

## 性能与体积

| 文档 | 内容 |
| --- | --- |
| [渲染基线与优化数据](rendering-baseline.md) | Node VM 场景、补丁体积、样式缓存、React Compiler 与原生动画的实测及限制。 |
| [图片优化与包体积](image-optimization.md) | 使用 `optimizeImages` 压缩图片资产。 |
| [实验性静态岛](static-islands.md) | 半编译渲染优化的用法、验证与基准。 |
| [渲染优化 Spec](rendering-optimization-spec.md) | 静态岛方案、里程碑与验收范围。 |

## 验证记录与研究

| 文档 | 内容 |
| --- | --- |
| [微信 API 验证结果](wx-api-verification.md) | 在微信开发者工具（iOS 模拟器）中验证过的 `wx.*` 行为。 |
| [PawDays 兼容性报告](pawdays-compatibility-report.md) | 真实应用依赖面的兼容性基线。 |
| [开源应用导入面与缺口频率](open-source-compatibility-report.md) | Expo Camera Example、Bluesky 的固定来源、适配边界及构建缺失导出报告。 |
| [SPEC](../SPEC.md)、[原型调研](../expo-weapp-research/README.md) | 最初的设计与调研，非发布代码。 |
