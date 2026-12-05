# 在 Expo 项目中集成

Expo 的 iOS、Android 和 Web 继续使用原来的入口及构建命令。微信构建由 `react-native-weapp` CLI 负责，业务组件仍然从 `react-native` 导入，CLI 在打包时将这些导入解析到微信实现。

## 1. 安装构建依赖

需要 Node `^20.19.0 || >=22.12.0`；当前包要求 React **19.3.0**。在本仓库根目录先运行 `pnpm install --frozen-lockfile`、`pnpm run build`，再运行 `pnpm run pack:facade <已有目录>` 得到 `react-native-weapp-0.0.1.tgz`。该命令将六个内部包的 workspace 依赖规范化并包含在门面包中；不要用直接 `npm pack` 或 `pnpm pack` 替代。切换到 Expo 项目根目录，检查 React 版本，然后把 tarball 作为开发依赖安装。若版本不匹配，先确认 Expo SDK 与 React 的兼容组合，不要强行升级 React 或忽略 peer 依赖错误。当前真实示例使用 Expo SDK 58，其他 SDK 尚未验证。

内部包目前不独立发布；门面 tarball 内部是一组物理副本。不要同时将单独安装的内部包和门面内置副本混用，否则 React 上下文和 segment 等内部状态可能重复，不能视为同一实例。

```sh
npm ls react --depth=0
npm install -D /path/to/react-native-weapp-0.0.1.tgz
```

## 2. 配置共享页面

在 Expo 项目根目录创建 `weapp.config.mjs`。`pages` 的键是微信页面路径，值是相对于配置文件的组件文件路径。第一个页面是小程序首页。每个文件默认导出 React 组件，组件可通过 `query` prop 读取小程序页面参数。

```js
export default {
  pages: {
    'pages/index/index': './src/screens/Home.tsx',
  },
  window: { navigationBarTitleText: '我的应用' },
  // 可选：替换或裁剪原生-only 模块
  alias: { 'legacy-module': './src/weapp/legacy-module.ts' },
  exclude: ['expo-widgets', 'widgets/PawDaysWidget', /\.ios\./],
  define: { FEATURE_FLAG: true },
  env: true,
};
```

`alias` 的值可以是相对配置文件的路径、包名，或 `false`（构建期替换为空实现）。命中别名后仍会走正常模块解析，因此 `@/foo` 可以指向目录并由 `index.ts(x)` 等扩展名补全；现有项目的 `tsconfig` 路径别名需要在此显式配置。多个别名同时匹配时，最长的键优先。用户别名优先于内置第三方适配，但不能覆盖 `react-native`、React 和 JSX runtime 的固定映射。`exclude` 的字符串可按导入 specifier 精确或包前缀匹配；含 `/` 且不是裸包名时也可按解析后的路径后缀（忽略扩展名）匹配，因此能移除静态 `require('../../widgets/Foo')`；正则分别从头测试每个 specifier 和解析路径。被排除模块导入本身不会抛错，调用或构造时才抛出说明该模块已从微信构建排除的错误。`define` 会作为编译期常量注入。`env` 默认开启，按 `process.env`、`.env.local`、`.env` 的优先级注入 `EXPO_PUBLIC_*`，同时把 `__DEV__` 定义为 `false`、未识别的 `process.env` 对象定义为空对象；`env: false` 时只保留 `NODE_ENV`。环境文件按 Node 的 dotenv 语法解析，支持多行引号值与行尾注释，读取出错会终止构建。微信构建不会自动读取 `.env.production` 等其他环境文件，也不会应用项目的 Metro 或 Babel 配置。

微信隐私接口声明需在此配置显式提供：`requiredPrivateInfos: ['getLocation']` 与 `permission: { 'scope.userLocation': { desc: '用于显示附近门店' } }` 会写入生成的微信 `app.json`，不会由 Expo 原生配置插件或 shim 自动开启。请替换为应用真实用途，仅声明实际使用的接口，并在微信后台完成对应的隐私保护指引与接口准入；生成 JSON 不等于用户授权。

页面分享需显式配置 `share: { message: true, timeline: true }`（默认关闭），适用于普通页面和 Expo Router，在 `Page()` 定义时生成对应回调；随后在页面使用 `useShareMessage` / `useShareTimeline`。开关只接受这两个可选布尔字段，不自动开启订阅消息、支付或云开发；Web 不模拟微信菜单和业务成功，见[微信原生能力指南](weapp-native-capabilities.md)。

`reactCompiler: true` 可为小程序和兼容层 Web 启用 React Compiler，默认关闭；只处理配置目录内的应用 JS/JSX/TS/TSX 实际文件，不处理 `node_modules`、库自身、构建输出或目录外符号链接。它不继承项目 Babel/Metro 配置、不编译依赖，仍使用已有 `.weapp` / `.native` 扩展顺序，Flow 依赖仍须显式 alias/exclude。编译器的 `react/compiler-runtime` 固定到库使用的 React 19.3.0；启用时不能用 alias 或 exclude 覆盖它。编译器不能解析的源码交还原构建器处理，不保证所有组件都会自动 memo；不符合 React 规则的代码必须自行修正。可与默认关闭的静态岛同时启用；性能收益及微信真机行为尚未验证。

`renderOptimization: { keyedChildren: true }` 在微信构建中提供长列表增量补丁。再给目标 `View` 或 `ScrollView` 加 `keyedChildren`，该列表的直接宿主子节点达到 64 个时才切换为按宿主 ID 查行数据。未标记的列表使用常规数组。Expo 项目可在 `.weapp.tsx` 中从 `react-native-weapp` 导入带类型的组件。单个列表可移除属性或传 `false` 回退。 [性能基线与适用范围](rendering-baseline.md#长列表按宿主-id-传输)

普通 Expo 项目可以直接配置 `./App.tsx`，前提是它默认导出兼容的页面组件。若项目有自定义启动文件，页面路径指向组件文件，Expo 的启动注册留在原入口。

使用 Expo Router 的项目可直接扫描现有路由目录，无需把 `expo-router/entry` 当作页面入口：

```js
export default {
  router: { appDir: './app', initialRoute: '/' }, // 根据项目改为 ./src/app 等
  window: { navigationBarTitleText: '我的应用' },
};
```

微信端只支持 [Expo Router](expo-router.md) 所列的路由和导航子集。如果仅共享某个独立页面，也可以继续使用 `pages` 配置，并通过 props 为共享组件传入导航回调。`pages` 路径不能与扫描出的路由页面重复。

## 3. 构建并在微信开发者工具打开

```sh
npx --no-install react-native-weapp
```

在微信开发者工具导入生成的 `dist-weapp/`。本地模拟器可以先用默认的 `touristappid`，也可以在 `weapp.config.mjs` 中通过 `appid` 指定项目的 AppID。`outDir` 可以改为其他目录名，路径仍相对于配置文件。重建会替换上次生成的目录，业务源码放在目录外。默认长度单位是 `px`；配置 `unit: 'rpx'` 后数值长度按 `rpxRatio`（默认 2，对应 375dp 设计宽度）换算为 rpx，浏览器预览始终使用 px。

默认仅自动读取配置目录或其父目录的 `app.json`，不会自动执行 `app.config.js` / `app.config.ts`。动态配置项目可在微信配置中显式调用项目安装的 Expo 配置解析器：

```js
import { getConfig } from 'expo/config';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
export default {
  router: { appDir: './app' },
  expoConfig: getConfig(projectRoot, { isPublicConfig: true }).exp,
};
```

这会执行项目的 Expo 配置；微信构建不会自动应用原生配置插件的效果。若动态配置依赖 `.env`，应在调用 `getConfig` 前自行加载环境变量：微信构建的 `.env` 读取只用于后续代码注入。构建会移除 Expo 公共配置排除的 `_internal`、`hooks`、`ios.config`、`android.config` 和更新签名字段；其余配置（包括 `extra`）及 `EXPO_PUBLIC_*` 仍会进入客户端产物，**不要放入密钥或其他秘密**。

构建日志会列出依赖图实际解析到的 shim、已排除的桩和已知严重降级；调用桩会抛错。生成目录还包含 `compatibility-report.json`，记录已解析 shim、排除模块和缺失导出，可[按独立应用样本汇总缺口频率](open-source-compatibility-report.md)。根据日志和兼容表检查每项能力：构建成功或缺失导出为空不代表模块行为与 Expo 原生实现相同，未触达的动态路径也不能据此判定。

## 从示例开始新项目

[Expo SDK 58 示例](../examples/expo-integration)保留 `expo-router/entry`，同一套路由既可由 Expo 构建，也可生成小程序和兼容层 Web 预览。示例使用 React Native 0.88.1，其 Node 要求为 `^22.13.0 || ^24.3.0 || >=26.0.0`（CI 使用 Node 24）：

```sh
pnpm install --frozen-lockfile
pnpm run build
cd examples/expo-integration
pnpm install --ignore-workspace --frozen-lockfile
pnpm --ignore-workspace run export:web       # 原生 Expo Web 产物 dist/
pnpm --ignore-workspace run build:weapp      # 小程序和兼容层 Web 预览
pnpm --ignore-workspace run web              # Expo Web 开发服务器
```

将 `dist-weapp/` 导入微信开发者工具；兼容层预览可运行 `python3 -m http.server 4174 --directory dist-web`。示例的 `file:../..` 指向当前仓库，pnpm 将库复制到示例的 `.pnpm` 虚拟存储，`node_modules/react-native-weapp` 是指向该副本的链接，不是指向工作区源码的链接；修改本库源码后需重新构建并重新安装示例依赖。复制示例到仓库外时，先将 `react-native-weapp` 依赖改为发布包或本地 tarball，并重新生成锁文件。原 Expo Web 与兼容层预览是不同构建，不能相互代替验证。

2026-12-03 的隔离 workspace 验证在 Node 20.19.0 和 22.12.0 上各通过 586 项测试及类型检查；Node 24.3.0 下通过 pnpm 冻结锁文件安装、物理副本检查、Expo Web 导出、小程序/兼容层 Web 构建和示例类型检查。另以单个规范化 tarball 离线安装，检查六个内置包、公开入口、CLI、类型与共享 PageContext；真实浏览器中计数从 0 更新到 2，地图显示占位，分享 hook 的 Web 不可用警告符合预期。此结果不代表微信开发者工具、iOS/Android 真机或独立安装其他内部包的兼容性已验证；没有上传或发布。

迁移前的示例 npm 锁文件曾报告 3 项中危告警，来自 Expo 的 `@expo/fingerprint` → `minimatch` 传递依赖；迁移后的 pnpm 锁文件尚未重新审计。不要对不可信的 glob 输入运行相关指纹工具，也不要盲目执行会更换 Expo 主版本的强制修复。

仓库里的「北岛咖啡」使用 [Dashboard 示例](../examples/Dashboard.tsx)。[微信构建配置](../weapp.config.mjs)
