# 调研结论

1. Expo 应用可以增加独立的小程序构建目标。相同 RN 页面已导出 Expo Web 和原生小程序工程。微信开发者工具模拟器已渲染页面、处理点击并返回 `wx.getWindowInfo` 的结果。真机运行仍待验证。
2. RNW 的纯 JS 逻辑可以逐项复用。实际 RNW 0.21.4 在宿主探针中输出 `div` 和原子 CSS 类，并通过浏览器事件实现 Pressable。Taro 直接运行的结果为 Unverified。
3. `createElement` 是宿主元素入口之一。单点替换实验得到新标签，却丢失了有效的 CSS 样式输出，且顶层 RNW `Text` 与 `View` 都请求 `div`。事件代理、布局、CSSOM 和入口各有独立依赖。
4. Taro 使用独立 React renderer，能承接返回 Taro 宿主元素的 RN API Adapter。Taro 4.3.3 的 React 18 peer 与 Expo SDK 58 的 React 19.3 需要独立依赖图。
5. 计数器最低需要 `View`、`Text`、`Pressable`、`StyleSheet`、`Platform` 和模块解析。业务组件样例另提供小范围 `TextInput`、`Image`、`ScrollView`。
6. MVP 选用独立 RN Adapter。RNW fork 需同时维护样式、宿主、事件、测量等接口。
7. Expo CLI 继续构建 iOS、Android、Web。微信目标由独立工程生成，当前路径无需修改 Expo 源码。
8. Metro 默认 resolver 可以解析传入的平台后缀。MVP 使用 Taro Webpack 解析小程序模块，Metro 继续用于 Expo。
9. Expo Modules Web registry 可作为协议参考。逐模块使用包别名或目标入口更容易覆盖 SDK 58 中混用直接导出、Web 实现、浏览器全局与 native view 的包。
10. 文件路由先编译原生页面映射，通过微信路由执行。单页面实验对照验证 Context 生命周期。动态路由参数、分享、分组和分包须逐项验收。
11. 纯 React/JS 包优先验证。Zustand、TanStack Query 有实验入口，依赖 RN 原生视图、JSI、浏览器 DOM 或 Node 调用的库需要逐库适配。
12. SecureStore、Reanimated worklets、原生 Screens、任意应用 URL 和完整后台定位需要不同的宿主能力。详见矩阵。
13. MVP 选方案 C，独立 RN Adapter + Taro，Expo 与 Taro 独立构建。Taro 编译、原生事件和运行尚需验证。
14. 长期保留独立 Adapter 的 API 契约并跟踪 Taro renderer 的 React 版本。仅在真实性能或 React 版本约束形成缺口时，用独立 Reconciler 对照决定是否替换 renderer。
15. 建议估算为 2–4 工程人周打通基础组件、基础样式、原生路由、剪贴板和发布验证。估算假设已具备微信 AppID、工具和两条 CI 链路，且首期页面依赖局限于矩阵 P0。最大的变数为 RN/React 版本、真机事件与布局差异、微信隐私审批和分包。

| 验收项 | 当前证据 |
|---|---|
| 同源 Expo Web | Expo 生产导出成功，JSDOM 执行导出 bundle 并验证计数交互 |
| 同源原生小程序工程 | 方案 D 生产构建成功，微信开发者工具 2.02.2609250 游客模式在模拟器中显示 `Platform: weapp`，两次点击后显示 `Count: 2` |
| `wx` 调用 | 模拟器直接调用 `wx.getWindowInfo` 并显示 `Native width: 390`，Node VM 测试也通过 |
| 路由与 Expo 模块 | 双页原生路由在微信开发者工具模拟器验证了参数、返回与 Layout 状态。单页路由及 Clipboard、Location 原生回调边界通过 Node VM 测试 |
| 性能负载 | 原生和独立 renderer 已在 Node VM 执行相同的计数与 100 行列表负载，记录产物字节、写入次数和 JSON 载荷。Taro 及微信耗时和内存待测 |
| Taro 构建与真机 | Taro 缓存缺失，真机预览需具备项目 AppID 与授权 |
| 研究交付 | 源码链路、矩阵、五方案、实验入口、基准、ADR 与路线图见本目录 |

参见 [实验与失败记录](risks-and-blockers.md)。
