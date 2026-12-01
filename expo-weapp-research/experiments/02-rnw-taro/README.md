# 02 RNW 直接交给 Taro

保持根 `react-native` import，Webpack 将其指向 RNW 0.21.4 的 ESM 入口。在 [Taro 工程](../04-rn-adapter/weapp) 运行 `pnpm build rnw`，检查文字、底色、间距、Pressable 和直接 click。版本见[版本表](../../references/versions.md)。

另从 [Expo 工程](../04-rn-adapter/expo) 执行 `pnpm probe:rnw`。真实 RNW 的无浏览器 SSR 探针得到以下宿主数据。

```json
{"type":"div","className":"css-view-g5y9jx r-padding-nsbfu8","style":{"marginTop":"5px"}}
{"type":"div","className":"css-text-146c3p1"}
{"type":"div","className":"css-view-g5y9jx r-cursor-1loqt21 r-touchAction-1otgn73"}
```

React `useState` 初值进入 RNW Text 产物。原子 padding 出现在 `StyleSheet.getSheet` 中，宿主参数携带 CSS 类。Expo Web 的浏览器事件测试验证 RNW Pressable 可点击。Taro 上的模板覆盖、样式规则和事件尚未执行，当前无 Taro 运行错误堆栈。 [源码调用链](../../docs/source-code-trace.md) · [安装原始错误](../../docs/risks-and-blockers.md)
