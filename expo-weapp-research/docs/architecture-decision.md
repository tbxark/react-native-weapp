# ADR 001 以独立 RN Adapter 接入微信小程序

状态为拟采用，Taro 编译和真机指标待验收。

Expo 继续负责原有目标。微信小程序入口使用构建 alias 将根 `react-native` import 导向独立 Adapter，`.weapp.*` 承载平台专有能力。Taro 路径负责页面与宿主模板，使用独立 React 18 依赖图。Expo 58 保持 React 19.3。Expo SDK 先按包提供有语义边界的 adapter，路由先用原生页面清单。

RNW 0.21.4 的实际宿主探针与单点替换显示，复用完整 RNW 需要同时适配标签、样式表与运行时事件。独立 Reconciler 对照已经在微信模拟器跑通同源页面，证明这个兼容层的 React 19 后端有可执行路径。全量树提交、固定模板与未覆盖的 HostConfig 接口仍影响 Reconciler 的维护成本和扩展性。

首个 Taro 构建应对照模拟器已测的同源交互，记录首屏、tap、回退、包大小和 setData。React 19 独有业务能力或 Taro 性能指标若成为实际阻塞，再重新评估方案 D。Expo/Metro 源码修改和 RNW fork 在 MVP 决策之外。 [方案评分](architecture-options.md) · [风险](risks-and-blockers.md)
