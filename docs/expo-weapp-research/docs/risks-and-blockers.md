# 风险与阻塞

| 项目 | 当前影响 | 证据与解除条件 |
|---|---|---|
| Taro npm 依赖 | 实验 01–08 的 Taro 编译、运行和对照性能待验证 | 沙箱 registry 连接失败。本机 pnpm 离线镜像缺 `@tarojs/cli@4.3.3` 和 `@tarojs/react@4.3.3`。需要可访问 npm 的构建环境或完整的本地缓存 |
| Expo 离线安装 | 已能以完全匹配的直接运行依赖完成真实生产导出。干净安装未验证 | 本机已有 Expo 58.1.0、React 19.3.0、RN 0.88.1、RNW 0.21.4、Metro runtime 58.0.17 的本地安装树。直接安装还需要 registry 元数据和 tarball |
| 微信 DevTools | CLI 自动化不可用，计数器和原生双页路由在 GUI 模拟器通过 | `listen EPERM 127.0.0.1:3799`。2.02.2609250 游客模式通过两个工程，单页与原生性能工程在目录选择或导入时遇到 UI 自动化超时 |
| 微信真机和账号能力 | 六个专有调用的真机与授予权限待验证 | 使用具备预览权限的测试 AppID、配套隐私配置与相应模板/商户测试环境 |
| React 版本分歧 | 共享源码使用 React 18 与 19 共同支持的特性 | Taro 4.3.3 renderer peer 为 React 18，Expo SDK 58 为 React 19.3 |
| RNW DOM 依赖 | 一点 host 替换无法覆盖样式、事件和测量 | 本地 RNW 探针观测到真实 DOM 标签和无效的替换后 style 数组 |
| 原生样式和输入协议 | 模拟器 counter 已运行。复杂尺寸、键盘、列表和无障碍待覆盖 | RN Yoga 默认布局、逻辑像素、视图层测量、事件与 WXSS 行为 |
| 微信官方资料 | 配额、页面栈和 setData 上限无法从当前查询核实 | 参考[微信运行限制](wechat-runtime-limits.md)，在真实测试项目和当前微信官方限制交叉验证 |

## 原始输出摘录

```text
curl: (7) Failed to connect to 127.0.0.1 port 8888 after 0 ms: Couldn't connect to server
curl: (6) Could not resolve host: registry.npmjs.org

Error: ERR_PNPM_NO_OFFLINE_META
  × installing dependencies
  ╰─▶ Failed to resolve dependency tree: Failed to resolve @tarojs/react@4.3.3 in package mirror

Error: ERR_PNPM_RESOLVING_NPM_RESOLVER_NETWORK_ERROR
  × installing dependencies
  ├─▶ Failed to resolve dependency tree: Failed to fetch metadata from https://registry.npmjs.org/@tarojs%2Freact
  ╰─▶ Operation not permitted (os error 1)

Error: ERR_PNPM_TARBALL_SIBLING_FETCH_FAILED
  × installing dependencies
  ╰─▶ Failed to fetch tarball for metro-core@0.87.1 from https://registry.npmjs.org/metro-core/-/metro-core-0.87.1.tgz in offline mode: snapshot not present in local store

✖ initialize error: Error: listen EPERM: operation not permitted 127.0.0.1:3799

Web Bundled 2577ms index.js (180 modules)
_expo/static/js/web/index-dd6a97dcef9f405737fda67470482fac.js (373KB)
Exported: dist
```

以 wx 游客模式验证的产物在设备选择器显示 `iPhone 12/13 (Pro)`，页面路径为 `pages/index/index`。模拟器按顺序显示 `Count: 0`、`Count: 1`、`Count: 2`，随后显示 `Native width: 390`。测试使用 `touristappid`，未申请真机预览。
