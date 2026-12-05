# ADR 001 以独立 RN Adapter 接入微信小程序

## 当前决策（2026-12-05）

保留独立 RN Adapter、自研 React reconciler 和生成的 WXML。RN/Expo 组件仍由 React 管理，微信 Page 与分段 Component 继续通过 `setData` 接收宿主树更新。短期把长列表的结构更新优化在微信传输层，使用构建开关启用并测量。业务允许窗口化时继续使用 `FlatList`。Skyline 以单页引擎对照获取独立证据，微信自定义组件桥接按实际组件需求推进。 [渲染实现](../../rendering-optimization-spec.md#22-本项目基线) · [列表补丁调研](../../direction-research/list-diff-patch.md) · [Skyline 调研](../../direction-research/skyline.md) · [原生桥接调研](../../direction-research/native-bridge.md)

## 原型阶段的提议

原型阶段拟采用 Taro，编译和真机指标当时待验收。

Expo 继续负责原有目标。微信小程序入口使用构建 alias 将根 `react-native` import 导向独立 Adapter，`.weapp.*` 承载平台专有能力。Taro 路径负责页面与宿主模板，使用独立 React 18 依赖图。Expo 58 保持 React 19.3。Expo SDK 先按包提供有语义边界的 adapter，路由先用原生页面清单。

RNW 0.21.4 的实际宿主探针与单点替换显示，复用完整 RNW 需要同时适配标签、样式表与运行时事件。独立 Reconciler 对照已经在微信模拟器跑通同源页面，证明这个兼容层的 React 19 后端有可执行路径。全量树提交、固定模板与未覆盖的 HostConfig 接口仍影响 Reconciler 的维护成本和扩展性。

首个 Taro 构建应对照模拟器已测的同源交互，记录首屏、tap、回退、包大小和 setData。React 19 独有业务能力或 Taro 性能指标若成为实际阻塞，再重新评估方案 D。Expo/Metro 源码修改和 RNW fork 在 MVP 决策之外。 [方案评分](architecture-options.md) · [风险](risks-and-blockers.md)
