# 微信小程序运行时与第三方库

微信小程序分逻辑层与视图层。宿主能力通过 `wx` 和小程序组件提供。模拟器的开发工具环境与手机系统不同。本次模拟器只验证了页面渲染、事件、状态更新和 `getWindowInfo`。以下运行时判断为平台接口或源码推断。微信官方域名的页面在当前网页查询环境返回不可访问，因此没有给出未交叉验证的配额、栈深、单次 `setData` 数值或不同基础库的最小版本。 [微信运行环境](https://developers.weixin.qq.com/miniprogram/dev/framework/runtime/env.html) · [分包](https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages/basic.html) · [setData 性能](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips/runtime_setData.html)

| 范围 | 适配约定与验证项 |
|---|---|
| JS engine / 全局对象 | 通过开发者工具模拟器、iOS 和 Android 各建 capability probe。微信目标提供 `wx`、App、Page 等。第三方代码避免根据 Taro 的模拟 `window` 误入 Web 环境 |
| ESM / CommonJS | 构建阶段统一为可被宿主加载的包内模块。D 产物已由开发者工具执行。动态 import 需验证编译降级和 `require.async` / 分包行为 |
| DOM / CSSOM | 逻辑层的模拟 DOM 只有选定 API，测量走视图层 selector query，WXSS 约束选择器、单位和动画 |
| Fetch / XHR / WebSocket | 小程序适配层以 `wx.request`、`wx.connectSocket` 为边界。核对合法域名、headers、TLS、abort、HTTP 错误、重连和后台恢复 |
| URL / URLSearchParams | 可使用 Taro 模拟实现或 WHATWG 子集，依赖需要路径编码、base URL、相等比较和重复 query 用例 |
| TextEncoder / TextDecoder、Buffer | 按能力检查，缺失时使用小型 UTF-8 / Uint8Array 适配。SSE 需要保留跨 chunk 字符的解码状态 |
| Blob / File | 使用文件路径、ArrayBuffer 和 FileSystemManager 定义 adapter，避免交给依赖隐式的 DOM File 事件 |
| AbortController | 检查原生支持，将 signal 转到 RequestTask.abort；取消回调、清理与 completion race 一同测试 |
| Timers | 业务对微信前后台暂停、节流与帧调度保持容错。scheduleMicrotask 做功能检查 |
| Storage / Crypto | wx storage 支持持久键值子集。涉及密码学、随机源、持久密钥时验证相应 API 或服务端能力 |
| Dynamic code execution | 依赖扫描检查 eval、Function 字符串和动态下载执行。包内静态编译、路由和组件映射在构建期完成 |
| Worker / WASM | 需要按微信包配置、加载方式、通信和基础库分别测试 |
| npm dependencies / 包大小 | 用 bundler 构建并检查依赖版本、引入的 Node builtin、循环依赖、tree shaking 与实际微信后台上传校验 |
| Subpackages | 在微信项目配置页和产物验证各 endpoint 的依赖边界，冷启动/预下载分组测试 |
| setData / 渲染性能 | 记录原生回调、视图更新时间、序列化字节与提交次数，区分冷启动和 JS 局部状态更新 |

## 第三方纯 JS 包

| 库 | 评估与最小 shim | 证据 |
|---|---|---|
| Zustand | 普通 store/hooks 候选，persist 改用 wx storage adapter | 有业务实验入口，Taro Unverified |
| Redux Toolkit | reducer 和状态队列候选；RTK Query 的请求与生命周期接 wx | 源码推断 |
| TanStack Query | React 状态与缓存候选；注入 queryFn、focus/online manager、取消 | 业务实验用 wx.request，Taro Unverified |
| Axios | 自定义微信 adapter，映射取消、responseType 和错误 | 方案推断，默认 XHR/Fetch 路线需验证 |
| Zod | 函数和数据校验候选，按目标版本检查 regex、URL 与 date | Unverified |
| React Hook Form | 使用 `Controller` 连接手写受控 Input，避免依赖 Web ref 事件结构 | Unverified |
| AI Streaming SDK | 可复用协议解码，需逐包核验 Fetch、Web Stream、Web Crypto、Node 条件、SSE headers 与错误边界 | Unverified |
| SSE / Stream Processing | `wx.request` 的 chunk 回调候选，将 ArrayBuffer 传增量 UTF-8 与 SSE 解析器，处理载荷分片、结束、取消与超时 | Unverified |

[Taro API 参考](https://docs.taro.zone/docs/apis/) · [微信 RequestTask](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/RequestTask.onChunkReceived.html) · [Zustand persist](https://zustand.docs.pmnd.rs/integrations/persisting-store-data) · [TanStack React Native](https://tanstack.com/query/latest/docs/framework/react/react-native) · [Axios adapters](https://github.com/axios/axios/tree/v1.x/lib/adapters)
