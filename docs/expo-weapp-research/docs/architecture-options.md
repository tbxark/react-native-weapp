# 架构候选

| 方案 | 可复用资产 | 当前证据 | 主要新增工程量 |
|---|---|---|---|
| A RNW + Taro | RNW 组件定义、Taro 模板与 runtime | RNW 宿主探针显示顶层 HTML 标签与原子 CSS。真实 Taro 直连 Unverified | HTML 或 host 映射、CSS 生成及注入、document 级监听、布局与 AppRegistry shim |
| B RNW fork | RNW 组件接口、vendor list 与部分算法 | 单点替换只改一个模块，存在 Text 与样式语义缺口 | 初步扫描至少 12 个入口/基础模块。View、Text、createElement、StyleSheet/dom、createDOMProps、useResponderEvents、PressResponder、useElementLayout、UIManager、Dimensions、AppRegistry/renderApplication、TextInputState。预计数百行起，复杂组件另计，尚未做完整 diff |
| C RN Adapter + Taro | React、Taro 的 renderer/runtime/weapp 插件与编译器，共享 RN 业务源码 | Adapter 的 3 个核心文件共 103 行，独立 renderer 对照调用同一 Adapter。真实 Taro 构建 Unverified | 公共 RN API 与布局/输入语义、Expo SDK 路由与模块边界 |
| D 独立 Reconciler | React、RN Adapter、微信组件。Taro 模板可作设计参考 | React 19.3 对照实现已生产构建并在微信模拟器运行 | host config、数据 diff/批处理、模板与深度、事件桥接、JS engine 差异、分包、工具和升级 |
| E AST 转换 | Babel/SWC 对静态 import、layout 和资产处理，继续用 Taro runtime | import 改写在已有 AST 工具中可表达，完整 RN 向模板编译尚未实现 | HOC、第三方依赖、动态 props 与 children、hooks 调度以及 sourcemap。保留 React runtime 的 import/资产转换适合作为 C 的辅助 |

方案 B 的 12 项按独立逻辑入口计数，多个目录下有额外依赖文件，未将其计为完整重写范围。单点替换为 21 行，核心依赖不变。方案 D 原型已有 Page 生命周期、布置树与点击派发，它按 commit 发送整棵树，只支持本实验所用的视图和文本关系，不能据此推断大型列表性能。 [源码链路](source-code-trace.md) · [实验记录](risks-and-blockers.md)

## 加权评分

评分为阶段性工程判断，5 为最佳，维护和初始成本的高分表示成本较低。性能以 Unverified 计，已评分部分按 90% 归一化。分数行给出直接证据或估算依据。

| 维度 | 权重 | A RNW + Taro | B RNW fork | C RN Adapter | D Reconciler | E AST |
|---|---:|---|---|---|---|---|
| RN API 兼容性 | 20% | 2，DOM 阻碍 | 3，可改语义 | 3，按 API 扩展 | 3，控制宿主 | 2，静态边界 |
| 代码复用 | 15% | 3，RNW 加 shim | 3，保留部分 vendor | 4，共享业务、用 Taro | 3，业务及 adapter | 3，源文件与 Taro |
| 长期维护 | 15% | 2，双隐式契约 | 1，上游合并 | 4，显式边界 | 2，维护宿主 | 3，限定转换可维护 |
| Expo SDK | 10% | 2，仍要 alias | 2，仍要 alias | 3，模块边界清楚 | 3，同样可 alias | 2，SDK 动态入口 |
| Expo Router | 10% | 2，Web 导航依赖 | 2，仍需微信路由 | 3，编译清单 | 3，可做同一清单 | 2，复杂 layout |
| 初始成本 | 10% | 2，跨多层 shim | 1，至少 12 面 | 4，小 API 集 | 2，原生宿主协议 | 2，分析器与兼容层 |
| 运行时性能 | 10% | Unverified | Unverified | Unverified | Unverified | Unverified |
| 工具链体验 | 5% | 2，多层诊断 | 2，自有 fork | 4，沿用 runner | 2，简化 CLI 仍待补 | 2，转换错误难定位 |
| 上游升级 | 5% | 2，依赖内部入口 | 1，反复合并 | 4，包边界 | 2，Reconciler HostConfig 变化 | 3，局部语法转换 |
| 归一化分 | 90% | 2.17 | 2.06 | 3.56 | 2.61 | 2.39 |

性能最坏/最好端点给总分最大 0.4 的差距，以 1–5 打分。可改变架构采用结果的验证包括 React 19 特性在业务中的真实依赖、Taro 原生表现或关键 API 覆盖。 [性能实验](performance-benchmark.md)
