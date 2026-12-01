# Expo for WeChat Mini Program

同一份 [Counter.tsx](experiments/04-rn-adapter/expo/src/Counter.tsx) 使用 React Native 的 `View`、`Text`、`Pressable`、`StyleSheet` 和 `Platform`。Expo Web 走 Expo Metro 与 React Native Web。小程序 PoC 按构建目标解析 RN Adapter 和 `.weapp.ts`，由点击触发 `wx.getWindowInfo()`。推荐架构采用 Taro，另有独立 React Reconciler 对照生成小程序工程。

## 运行

实验使用 Node 26.13.1、pnpm 12.23.0。生产 Web 产物在 Expo 工程的 `dist/`。

```sh
cd experiments/04-rn-adapter/expo
pnpm install --frozen-lockfile
pnpm build:web
pnpm --dir test install --frozen-lockfile
pnpm test:web
pnpm probe:rnw
pnpm probe:rnw --patch
```

独立 renderer 对照从同一份 TSX 生成 `app.json`、`app.js`、页面 JS/JSON/WXML/WXSS。用微信开发者工具导入生成的 `dist/`。在 2.02.2609250 游客模式的 iPhone 12/13 模拟器中，点击两次后显示 `Count: 2`，调用 `wx.getWindowInfo` 后显示 `Native width: 390`。Node 测试另用模拟 `Page`、`setData` 与 `wx` 验证生成 JS。

```sh
cd experiments/09-reconciler-control
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

独立 renderer 对照还覆盖原生页面栈、单页路由、Clipboard 和 Location。测试构建小程序产物并用 Node VM 验证路由参数、返回行为、Layout 状态及原生回调边界。 [脱机测试命令](experiments/09-reconciler-control/README.md)

Taro 推荐路径在独立工程使用 React 18。每次构建从实验源码生成 `src/proof` 和 `src/app.config.ts`。同一 Taro 工程每次运行一个构建。微信开发者工具导入 `weapp/`，默认读取 `dist/`。

```sh
cd experiments/04-rn-adapter/weapp
pnpm install
pnpm build adapter
pnpm dev
```

Taro 对照入口使用 `pnpm build baseline`、`pnpm build rnw`、`pnpm build rnw-patch`、`pnpm build expo-module`、`pnpm build router-native`、`pnpm build router-single`、`pnpm build business`。追加 `--prepare` 可只生成构建输入。适配层的脱机测试可直接运行 `node --test test/*.test.mjs`。

## 复杂布局对照

用同一份 [LayoutLab.tsx](experiments/04-rn-adapter/expo/src/LayoutLab.tsx) 渲染咖啡店经营看板。页面使用固定示例数据，覆盖双列卡片、圆角裁剪、柱图、长文本和滚动订单列表。

| 目标 | 构建与预览 |
| --- | --- |
| Expo Web | 在 `experiments/04-rn-adapter/expo` 运行 `pnpm build:layout`，用浏览器打开 `dist-layout/phone.html` 查看 390 px 窄屏版。 |
| 微信小程序 | 在 `experiments/09-reconciler-control` 运行 `pnpm build layout`，用微信开发者工具导入 `dist-layout/`。 |
| Taro | 在 `experiments/04-rn-adapter/weapp` 运行 `pnpm build layout`。当前已验证 `node run.mjs layout --prepare`，Taro 4.3.3 依赖未装齐，产物待验证。 |

Safari 390 px 预览与微信 iPhone 12/13 模拟器均显示完整的双列卡片、柱图和右侧金额。验收时修复了两处差异。Web 根容器改为占满视口宽度，解决窄屏右侧裁切。微信样式序列化为未设置的边框边补零宽度，解决单边分隔线带出的黑色描边。

两套产物的交互测试覆盖「本周」营业额更新为 `¥16,842`、「仅看备餐中」将 6 笔订单筛为 2 笔。小程序产物使用原生 `scroll-view`。这次核验覆盖上述桌面浏览器和微信模拟器。

## 调研入口

- [结论与验收状态](docs/executive-summary.md)
- [Expo 与 Metro 源码](docs/expo-internals.md)、[RNW 源码](docs/rnw-internals.md)、[Taro 源码](docs/taro-internals.md)、[调用链](docs/source-code-trace.md)
- [候选方案](docs/architecture-options.md)、[RN API 矩阵](docs/compatibility-matrix.md)、[Expo SDK 矩阵](docs/expo-sdk-adaptation.md)、[Expo Router](docs/expo-router-adaptation.md)
- [微信环境](docs/wechat-runtime-limits.md)、[工具链](docs/build-toolchain.md)、[基准](docs/performance-benchmark.md)
- [风险与阻塞](docs/risks-and-blockers.md)、[ADR](docs/architecture-decision.md)、[路线图](docs/implementation-roadmap.md)
- [版本](references/versions.md)、[许可证](references/licenses.md)、[关联项目](references/repositories.md)
