# 05 Expo Module Adapter

比较简单的 Clipboard 与需宿主权限的 Location。业务保留 `expo-clipboard`、`expo-location` module specifier，两个包以 exact alias 指向目标实现。

在 [Taro 工程](../04-rn-adapter/weapp) 执行 `pnpm build expo-module`，用具有定位能力的测试 AppID 检查用户授权、拒绝和成功。Node 脱机执行 `node --test test/expo-module.test.mjs`。Clipboard 成功/失败、WGS84 结果/错误路径均通过 mock 测试。

独立 renderer 对照使用同一份页面运行 `node build.mjs expo-module` 生成小程序工程。Node VM 点击页面按钮并观察产物调用 `wx.setClipboardData`、`wx.getLocation` 后的界面更新，覆盖剪贴板成功、WGS84 定位成功及授权失败。Location 只提供无参数前台定位，真实权限与 iOS/Android 样本仍待运行。 [对照命令](../09-reconciler-control/README.md) · [SDK 分析](../../docs/expo-sdk-adaptation.md) · [安装错误](../../docs/risks-and-blockers.md)
