# 03 RNW 单模块替换

验证只替换 `exports/createElement` 能覆盖哪些行为。只引入 21 行 adapter 和一处模块解析替换，RNW 与 React 版本同实验 02，新增运行时依赖为 0。

从 [Expo 工程](../04-rn-adapter/expo) 执行 `pnpm probe:rnw --patch`。实际 RNW CJS 解析 hook 命中单点替换。在 [Taro 工程](../04-rn-adapter/weapp) 执行 `pnpm build rnw-patch` 使用同一份 shim 验证 ESM 路线，当前阻塞在 Taro 依赖阶段。

```text
<view style="0:[object Object];2:[object Object],[object Object]"><view style="1:[object Object]">Count: 0</view>...
```

替换足以改变 host 类型，顶层 View/Text 均产生 `view`，编译前样式数组也需要另行处理。Pressable 的 responder 与布局 hooks 仍在 RNW 调用方，事件部分只有源码证据。 [实际探针](../04-rn-adapter/expo/test/rnw-probe.cjs) · [错误记录](../../docs/risks-and-blockers.md)
