# 构建工具链

| 方式 | 产物负责方 | 可行性与成本 |
|---|---|---|
| A Expo Metro + 独立 Taro | Expo 原目标照标准入口构建，Taro 处理小程序项目、模板、CSS、JS 与 watch | 候选 MVP。构建协议清楚，需解决 React 版本、资源与两套解析配置 |
| B Metro + 小程序插件 | Metro 打 JS，独立 weapp runner 生成 App/Page、组件模板、WXSS、JSON、分包 | 需定义 Metro payload 与小程序模块加载、分包的合同，跑通 HMR 和样式生成后才有单 bundler 价值 |
| C Expo WeApp CLI | 独立 CLI 读取 Expo config、准备小程序构建输入、调用选定 backend | 可在 A 上演进。控制 dev/build/watch 项目入口，尽量复用 runner |

隔离的 Taro 工程是当前最小运行单位。现有 Expo 工程照常注册入口，Taro 另建 `src/app.tsx` 和页面包装。PoC staging 用字节复制保留业务代码与 imports，正式 CLI 可从别名或源码项目根读取共享文件，处理 watch 和 Metro/Taro 实际路径。多个 React 单例/版本只在各自产物内解析。Monorepo 可共享纯源码工作区，需以真实包解析图和锁定版本验证 npm、pnpm（包括软链）、Yarn linker 模式。PoC 只使用 pnpm 与本地缓存验证。

| 能力 | MVP 方案 |
|---|---|
| Babel、TS | 共享业务语法配置与平台类型策略。Expo 用 babel-preset-expo，Taro 用 babel-preset-taro，保留 bundler 特定宏与 platform resolution |
| 静态资源、字体 | 先相对文件和已配置 CDN URL，记录请求、包内尺寸和文件路径。后续生成 RN asset registry 映射以及 wx.loadFontFace |
| 环境变量 | 明确公共变量白名单，构建时内联。使用 Expo config 取应用公开字段 |
| Source Map / Tree Shaking | 沿用 runner defaults 后检查发布产物。记录别名副作用、RNW 索引及产物中实际依赖 |
| Fast Refresh / Watch | Taro watch 生成功能由 DevTools 重新加载产物。Fast Refresh 与组件状态保留要实测 |
| DevTools / CI/CD | 先 CLI 或 GUI 导入独立目标，CI 构建并校验 app.json、WXML、引用与包大小，授权后另接 miniprogram-ci |
| 分包 / 生产 | 路由 manifest 生成 subpackages，检查主包与子包间共享模块、资源、预加载和用户页面回退 |

[Expo Metro](https://docs.expo.dev/guides/customizing-metro/) · [Taro 项目配置](https://docs.taro.zone/docs/project-config) · [Taro 编译模式](https://docs.taro.zone/docs/config-detail)
