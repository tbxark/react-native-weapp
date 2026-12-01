# 09 独立 React Reconciler 对照

React 19.3.0 和 Reconciler 0.34.0 消费 [Expo 共用计数器](../04-rn-adapter/expo/src/Counter.tsx) 及 RN Adapter。Rolldown 1.2.19 将依赖编入小程序 Page，选择 `.weapp.ts`，每次 React commit 把测试页面的 tree 经 `setData` 传给 WXML 模板。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

将本目录 `dist/` 导入微信 DevTools。2.02.2609250 游客模式 iPhone 12/13 (Pro) 模拟器验证了 `Count: 0 → 1 → 2`、`Platform: weapp` 和 `Native width: 390`。脱机装载相同 Page bundle 的测试也验证树更新和绑定键。样式和宿主化仅承诺本例的所用属性及 View/Text。模板深度固定，更新发送整棵树，真机行为、全面 RN API、异步渲染特性与列表性能尚未验证。 [日志](../../docs/risks-and-blockers.md) · [方案对比](../../docs/architecture-options.md)

`pnpm test` 构建并执行两个路由产物和 Expo 模块产物。已有依赖时可脱机复现。

```sh
node build.mjs
node build.mjs router-native
node build.mjs router-single
node build.mjs expo-module
node --test test/*.test.mjs
```

三个实验的输出分别位于 `dist-router-native/`、`dist-router-single/` 和 `dist-expo-module/`。Node VM 执行实际 bundle，并代入小程序的注册入口、页面栈、`setData` 和相关 `wx` 回调。双页路由也已在微信 DevTools 复验，单页路由、Expo 模块的微信宿主运行与真机结果待验证。 [双页路由结果](../06-expo-router/README.md)

`node build.mjs benchmark` 和 `node build.mjs benchmark --dev` 构建同一个 100 行列表负载的生产版及开发版。 [性能基准](../08-benchmark/README.md)
