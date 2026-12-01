# 04 独立 RN Adapter

验证以根包 alias 选择独立 RN API 实现，业务 TSX 使用同一文件和 RN import。Expo Web 用 RNW，微信目标的 minimum API 是 View、Text、Pressable、StyleSheet、Platform。

按 [根 README](../../README.md) 安装和构建。Expo Web 导出和 JSDOM 交互通过。Taro `node run.mjs adapter --prepare` 后，可使用 `cmp src/proof/Counter.tsx ../expo/src/Counter.tsx` 验证引用同源。Node 适配测试覆盖样式、平台 select、专有 API。

推荐的 Taro runner 未安装。为运行同源页面，实验 09 复用 Adapter 和 React 19.3，生成真实小程序产物并通过微信 DevTools 测试。 [实验 09](../09-reconciler-control/README.md) · [环境版本](../../references/versions.md) · [构建日志](../../docs/risks-and-blockers.md)
