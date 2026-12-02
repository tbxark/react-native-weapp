# react-native-weapp

`react-native-weapp` 将 React Native 0.88 的核心组件编译成微信小程序工程。业务页面沿用 `import { View, Text } from 'react-native'`。CLI 在小程序构建中将这些导入解析到微信版本。

## 运行看板示例

在仓库根目录执行以下命令。构建需要 Node 20.19+ 或 22.12+，运行时使用 React 19.3.0。

```sh
npm ci
npm run build:example
npm test
npm run test:types
```

在微信开发者工具导入 `dist-weapp/`。仓库自带的 [构建配置](weapp.config.mjs) 使用 [看板源码](examples/Dashboard.tsx)。测试会生成双页工程，并执行编译后的页面代码来验证周期切换、订单筛选和页面卸载。

用 `npm run build:components` 构建 [组件示例](examples/Components.tsx)，在开发者工具导入 `dist-weapp-components/`。示例覆盖本地图片、受控输入、开关、下拉刷新、列表、弹层和抽屉。`npm test` 还会执行该产物并核对这些组件的事件和状态更新。

## 组件与功能 Showcase

```sh
npm run build:showcase
```

在微信开发者工具导入 `dist-weapp-showcase/`。默认使用游客 AppID；如工具要求真实 AppID，可执行 `WEAPP_APPID=你的AppID npm run build:showcase`。Web 预览可执行 `python3 -m http.server 4173 --directory dist-web-showcase`，然后打开 `http://localhost:4173/`。

Showcase 使用 5 个底部 tab（基础、交互、列表、平台、路由），每个 tab 列出示例分类，点击分类进入动态详情页；详情页支持返回、预期说明和正常/异常标记。底部 tab 在同一个微信页面内切换，而不是切换 tab 页面，避免首次进入某个 tab 时整页重建造成的白屏。标记按分类保存在隔离的 AsyncStorage 键中，微信端跨页面和重启保留，Web 预览使用内存；详情页可重置本分类标记。回调发生不等于视觉或真机表现通过，建议在微信开发者工具和 iOS/Android 真机分别检查。

- 「交互 → 输入」包含预约选择器，可修改日期和时间、锁定和重置。微信端还可检查取消回调。
- 「平台 → 设备与生态」可加载手动输入的 HTTPS 图片，查看微信临时文件地址和独立的图片加载结果。微信要求配置下载域名。
- 「路由 → 路由」可读取微信冷启动和最近前台入口，并在两端测试中文、空格和分隔符的链接编码。

剪贴板、震动、文件和相册等有副作用或需要权限的操作只在点击后触发；存储示例仅读写自身测试键，不会清空用户数据。文件和图片处理示例仅创建专用测试文件，并提供删除按钮。Web 是本库的微信兼容层预览，并非 React Native Web，微信专有能力和下拉刷新在 Web 不可用。

## 在 Expo 项目中集成

Expo 的 iOS、Android 和 Web 继续使用原来的入口及构建命令。微信构建由 `react-native-weapp` CLI 负责，业务组件仍然从 `react-native` 导入，CLI 在打包时将这些导入解析到微信实现。

### 1. 安装构建依赖

需要 Node `^20.19.0 || >=22.12.0`；当前包要求 React **19.3.0**。在本仓库根目录运行 `npm pack`，得到 `react-native-weapp-0.0.1.tgz`。切换到 Expo 项目根目录，检查 React 版本，然后把 tarball 作为开发依赖安装。若版本不匹配，先确认 Expo SDK 与 React 的兼容组合，不要强行升级 React 或忽略 peer 依赖错误。当前真实示例使用 Expo SDK 58，其他 SDK 尚未验证。

```sh
npm ls react --depth=0
npm install -D /path/to/react-native-weapp-0.0.1.tgz
```

### 2. 配置共享页面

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

普通 Expo 项目可以直接配置 `./App.tsx`，前提是它默认导出兼容的页面组件。若项目有自定义启动文件，页面路径指向组件文件，Expo 的启动注册留在原入口。

使用 Expo Router 的项目可直接扫描现有路由目录，无需把 `expo-router/entry` 当作页面入口：

```js
export default {
  router: { appDir: './app', initialRoute: '/' }, // 根据项目改为 ./src/app 等
  window: { navigationBarTitleText: '我的应用' },
};
```

微信端只支持下面 [Expo Router](#expo-router) 所列的路由和导航子集。如果仅共享某个独立页面，也可以继续使用 `pages` 配置，并通过 props 为共享组件传入导航回调。`pages` 路径不能与扫描出的路由页面重复。

### 3. 构建并在微信开发者工具打开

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

构建日志会列出依赖图实际解析到的 shim、已排除的桩和已知严重降级；调用桩会抛错。根据日志和下表检查每项能力：构建成功不代表模块行为与 Expo 原生实现相同，未触达的动态路径也不能据此判定。

### 从示例开始新项目

[Expo SDK 58 示例](examples/expo-integration)保留 `expo-router/entry`，同一套路由既可由 Expo 构建，也可生成小程序和兼容层 Web 预览。示例使用 React Native 0.88.1，其 Node 要求为 `^22.13.0 || ^24.3.0 || >=26.0.0`（CI 使用 Node 24）：

```sh
cd examples/expo-integration
npm ci --install-links
npm run export:web       # 原生 Expo Web 产物 dist/
npm run build:weapp      # 小程序 dist-weapp/ 和兼容层预览 dist-web/
npm run web              # Expo Web 开发服务器
```

将 `dist-weapp/` 导入微信开发者工具；兼容层预览可运行 `python3 -m http.server 4174 --directory dist-web`。示例的 `file:../..` 指向当前仓库，`--install-links` 将库安装为副本；修改本库源码后需重新安装示例依赖。复制示例到仓库外时，先将 `react-native-weapp` 依赖改为发布包或本地 tarball，并重新生成锁文件。原 Expo Web 与兼容层预览是不同构建，不能相互代替验证。

示例锁文件的 `npm audit` 当前报告 3 项中危告警，来自 Expo 的 `@expo/fingerprint` → `minimatch` 传递依赖；不要对不可信的 glob 输入运行相关指纹工具。`npm audit fix --force` 会建议更换 Expo 主版本，不应盲目执行。

仓库里的「北岛咖啡」使用 [Dashboard 示例](examples/Dashboard.tsx)。[微信构建配置](weapp.config.mjs)

## Expo 生态包 shim

构建默认把常见 Expo/RN 生态包自动替换为小程序实现（`shims` 配置，默认 `true`；`shims: false` 全部关闭 shim，`shims: { 'expo-image': false }` 关闭单个）。优先级：用户 `alias` > shim > 排除规则 > 原包；关闭 shim 不会关闭默认排除。只有显式列出的 specifier 会被替换，包含 `expo-file-system/legacy`、`expo-router/js-tabs` 和 `expo-router/entry`；其他子路径不自动匹配。`expoConfig` 可传配置对象、`{ expo: ... }` 对象，或对应的 JSON 文件路径；未配置时读取 `<configDir>/app.json` 或其父目录 `app.json` 的 `expo` 字段，微信与兼容层 Web 均注入该编译期常量。`window.navigationStyle === 'custom'` 决定 safe-area 顶部 inset 是否包含状态栏。

| 包 | 微信端映射与已知差距 |
| --- | --- |
| `expo` | `registerRootComponent`/`reloadAppAsync` 为空操作，`isRunningInExpoGo()` 为 false。`expo/<subpath>` 导入替换为调用时抛错的桩。 |
| `expo-asset` | 已打包资源直接可用。微信网络资源通过 `wx.downloadFile` 下载，`localUri` 指向临时文件，相同 URL 的并发下载共用请求。`useAssets` 返回加载结果或错误，以首次渲染的资源列表为准。浏览器预览沿用资源 URL。 |
| `expo-constants` | `expoConfig` 来自编译期注入；`statusBarHeight` 读 `wx.getWindowInfo`；其余为静态占位。 |
| `expo-font` | `loadAsync`/`useFonts` 走 `wx.loadFontFace`（`global: true`）；本地 `.ttf/.otf/.woff/.woff2` 字体在打包时内联为 base64 data URI（已验证 `wx.loadFontFace` 拒绝包内路径、接受 data URI），远程 URL 字体直传。Web 预览通过 `FontFace` 加载并注册字体。同名字体共享进行中的请求，失败可重试。`loadAsync` 会在失败时拒绝，`useFonts` 返回 `[false, error]`。卸载在 Web 会移除已注册的字体，在微信仅清除 shim 的加载记录。 |
| `expo-haptics` | impact/selection 映射 `wx.vibrateShort`（Soft→light、Rigid→heavy），Error 通知映射 `wx.vibrateLong`。 |
| `expo-localization` | 语言来自 `wx.getAppBaseInfo().language`；日历时区用 `Intl`；`measurementSystem` 固定 metric。 |
| `expo-status-bar` | `StatusBar`/`setStatusBarStyle` 映射 `wx.setNavigationBarColor`；hidden/translucent 等为空操作。 |
| `expo-splash-screen` | 全部为空操作（小程序无启动屏概念）。 |
| `expo-system-ui` | `setBackgroundColorAsync` 调 `wx.setBackgroundColor` 并记忆颜色。 |
| `expo-glass-effect` | `GlassView`/`GlassContainer` 透传为普通 `View`，液态玻璃能力查询返回 false。 |
| `expo-linear-gradient` | 按 start/end 向量计算 CSS 角度，渲染为 `backgroundImage` 渐变。 |
| `expo-image` | `contentFit` 映射小程序 image mode，事件 reshape；prefetch/缓存清理为占位实现。 |
| `expo-image-picker` | 走 `wx.chooseMedia`（相册/相机），支持 `images`/`videos` 媒体类型及其数组；图片尺寸经 `wx.getImageInfo` 尽力补全，视频尺寸使用微信返回值。权限接口恒 granted，视频时长单位和真机行为仍需验证。 |
| `expo-file-system`、`expo-file-system/legacy` | 新 API（`File`/`Directory`/`Paths`/`FileMode`）与 legacy 函数 API 基于 `wx.getFileSystemManager()`；`File.write` 与旧版 `writeAsStringAsync` 均支持通过 `append: true` 追加内容，也支持 base64 写入。`Paths.document` 和 `Paths.cache` 返回 `Directory`。`Paths` 保留微信虚拟根路径，并归一化 `.` 和 `..`。`Paths.relative` 在同一根路径内返回相对路径，跨根时返回归一化后的目标路径。目录复制与移动会先检查源目录，并拒绝相同路径或互相包含的路径。`File.copy` 与 `File.move` 接受已有的 `Directory`，并在其中沿用源文件名。两者默认保护已有目标文件，传入 `{ overwrite: true }` 时允许底层文件系统替换目标。自动创建父目录时，若路径被文件占用或创建失败，操作会停止并报错。下载遇非 2xx 状态会报错。新 API 在允许覆盖时须显式传入 `idempotent: true`，默认会在写入前再次检查原目标路径。下载目标须为文件。`File.open()` 提供同步与 Promise 版的字节读写，检查读写模式、偏移量及关闭状态。句柄按打开时的路径读写完整文件。无 wx 或文件操作失败时，异步方法返回拒绝的 Promise，同步方法抛错。 |
| `expo-image-manipulator` | 按顺序使用 `wx.createOffscreenCanvas` 绘制；多步变换会产生中间 PNG 文件并尽力删除，清理失败时可能残留图片。提供假 canvas 回归测试，真机格式及几何行为尚未验证。 |
| `expo-secure-store` | 微信端没有等价的安全存储。`isAvailableAsync()` 返回 `false`，读写和删除操作会报错；不会访问或删除旧版存入普通存储的 `rnw-secure:` 数据。 |
| `@react-native-async-storage/async-storage` | 使用 `rnw-async:` 命名空间包装 wx storage；`mergeItem` 递归合并 JSON 对象并替换数组，存储失败会拒绝 Promise 并通知回调。`clear()` 只清理该前缀，不删除其他微信存储键。旧版无前缀键不会自动迁移；无 wx 环境退化为内存 Map（用于 web/测试）。 |
| `react-native-safe-area-context` | `initialMetrics` 为首屏种子。挂载后及窗口变化时读取实时尺寸。微信 inset 来自 `wx.getWindowInfo().safeArea`，使用系统导航栏时 top 为 0。Web 预览使用窗口尺寸，inset 为 0。嵌套 Provider 也使用应用窗口坐标。 |
| `react-native-gesture-handler` | 组件透传、Gesture 链式构建器可用，但手势永远不会触发。 |
| `react-native-screens` | 全部为 View 透传/空实现，`screensEnabled()` 为 false。 |
| `react-native-svg` | 把 SVG 子树序列化为 XML，以 data-URI 背景图渲染（`lucide-react-native` 一类图标库可用）；滤镜/动画/事件不支持，`SvgUri` 退化为普通 Image。 |
| `@react-native-community/datetimepicker` | 默认组件支持声明式 `date` 和 `time`。微信点击当前值打开原生 `picker`，Web 使用日期/时间输入框。支持受控 `value`、`disabled`、日期上下限、`onValueChange` 及旧 `onChange`。微信取消事件支持 `onDismiss`，Web 仅报告选值。Android 命令式弹窗、`datetime`、`countdown`、自定义时区和原生外观属性暂不可用。 |
| `expo-linking` | `getInitialURL` 和 `parseInitialURLAsync` 读取冷启动入口。`getLinkingURL`、`useLinkingURL`（含 `useURL` 别名）及 `url` 监听读取前台入口。入口编码为 `weapp:///pages/…?query`。`createURL` 将参数追加到现有查询中并保留片段，`parse` 执行解码。`openURL` 返回不支持错误。 |

默认排除（用户 `alias` 同名片优先）：`expo-widgets`、`@expo/ui`、`expo-build-properties`、`expo-dev-client`、`expo-dev-launcher`、`expo-dev-menu`、`expo-updates` 及 `expo/` 子路径，这些导入替换为「调用时才抛错」的桩模块。图片资产复制到 `assets/` 并以 URL 字符串导出；`.ttf/.otf/.woff/.woff2` 字体文件内联为 base64 data URI（大字体注意包体积，超过 200KB 会有构建警告）。

日期与时间选择器使用设备本地时区，日期选择保留原来的时刻，时间选择保留原来的日期。选值回调提供 `Date`、毫秒时间戳及 UTC 偏移分钟数。可运行 [`examples/Verify.tsx`](examples/Verify.tsx) 查看控件和事件。[React Native DateTimePicker](https://github.com/react-native-datetimepicker/datetimepicker)，[微信 picker](https://developers.weixin.qq.com/miniprogram/dev/component/picker.html)

使用 `await Asset.fromURI(url).downloadAsync()` 后，可将返回对象的 `localUri` 传给图片或文件 API。微信要求 HTTPS 下载域名在白名单中，临时文件由平台管理，跨会话使用需要另存。失败时 Promise 拒绝，同一 Asset 可重试。构建内的图片与字体仍可离线加载。[Expo Asset](https://docs.expo.dev/versions/latest/sdk/asset/)，[微信 downloadFile](https://developers.weixin.qq.com/miniprogram/dev/api/network/download/wx.downloadFile.html)

## 图片优化与包体积

微信小程序主包上限 2MB，图片资产往往占大头。配置 `optimizeImages` 可在构建时用 [sharp](https://sharp.pixelplumbing.com/)（需自行安装：`npm install -D sharp`）重压缩 PNG/JPEG 资产：

```js
export default {
  optimizeImages: true,                          // 保持原格式重压缩，质量 80
  // 或 { quality: 75 }                           // 自定义质量（1-100）
  // 或 { format: 'webp', quality: 80 }           // 转 webp，体积最小
};
```

- PNG 经 palette 量化、JPEG 经 mozjpeg 重编码，实测一个真实应用的照片资产 2259KB → 708KB（保持格式）或 573KB（webp），整包 3.2MB → 1.4MB。
- webp 已在微信开发者工具模拟器中验证可正常渲染（含透明通道，见 `docs/wx-api-verification.md`）；真机未验证，介意兼容可用默认的保持格式模式。
- `sharp` 优先从当前项目解析。一个进程可以使用各项目自己的安装分别构建。
- GIF（可能带动画）、SVG、webp 输入不处理，按字节原样拷贝；尺寸不变。
- 文件名哈希按优化后的字节计算，长期缓存安全。
- sharp 优先从用户项目解析（兼容 pnpm monorepo），找不到时回退库自身安装；都没有则报错提示安装。

更大型的应用应考虑微信分包（subpackages），本库暂不支持。

## 页面布局语义

页面根节点包裹在 `.rnw-root`（`height:100%; display:flex; flex-direction:column; overflow:hidden`）中：页面本身不可滚动，与 RN 一致——可滚动内容必须放在 `ScrollView`/`FlatList` 内（内部滚动），`position:absolute; bottom` 元素相对视口定位。该行为已在微信开发者工具中验证（详见 `docs/wx-api-verification.md`）。

宿主默认样式与 RN 对齐：页面默认使用 14px 系统字体，`view`、`text`、输入控件等宿主元素使用 `box-sizing: border-box`，表单控件继承页面字体。`pointerEvents` 支持 `auto`、`none`、`box-none` 和 `box-only`；`box-none` 的容器本身不接收触摸、其子节点仍可点击，`box-only` 相反。覆盖层和底部弹层应使用 `pointerEvents="box-none"`，避免透明容器吞掉底层点击。

## 实验性静态岛

默认关闭。微信构建可在 `weapp.config.mjs` 中设置 `renderOptimization: { staticIslands: true }`，为部分结构稳定的 `View` / `Text` 子树生成专用 WXML。React 仍正常运行，动态文本和样式仍由运行时计算；无法静态确认或运行时不匹配的结构回退到通用模板。Web 构建不启用该转换。

首版只处理项目内可确认来自 `react-native` 的直接 `View` / `Text` 导入；事件、引用、其他属性、复杂子组件、条件和循环等不在岛内编译。此功能尚需微信开发者工具和 iOS/Android 真机的完整验证，不能假设一定更快。方案与验收范围见 [`docs/rendering-optimization-spec.md`](docs/rendering-optimization-spec.md)。

在本仓库根目录运行 `node bin/react-native-weapp.mjs weapp.static-islands.config.mjs` 构建验证页，在微信开发者工具导入 `dist-weapp-static-islands/`，依次切换文本、宽度及点击计数，再进入列表与深层视图页验证。以 `STATIC_ISLANDS=false` 运行同一命令可构建 `dist-weapp-static-baseline/` 对照版本。需要真实 AppID 时，在命令前设置 `WEAPP_APPID`；真机验证需要用户自行在开发者工具中操作，本命令不会上传。

验证页可额外设置 `RENDER_METRICS=true`，将最多 10000 条本地统计记录保存在 `wx.__rnWeappMetricRecords`；在调试器中读取或将数组长度置零，不会自动上传。两组构建须使用相同的埋点设置；统计不包含业务值，且不代表屏幕绘制耗时。例如在仓库根目录构建两组：

```sh
RENDER_METRICS=true WEAPP_APPID=你的AppID node bin/react-native-weapp.mjs weapp.static-islands.config.mjs
STATIC_ISLANDS=false RENDER_METRICS=true WEAPP_APPID=你的AppID node bin/react-native-weapp.mjs weapp.static-islands.config.mjs
```

在同一真机上交替测试两组，记录微信版本、基础库、设备、操作结果及性能工具的首屏和交互耗时；iOS 和 Android 分别记录。真机数据不可由模拟器或 Node 基准代替。

在本仓库根目录可运行 `node scripts/benchmark-rendering.mjs --mode compare --iterations 100` 交错采集两组数据，也可选择 `--mode baseline` 或 `--mode optimized`。报告来自 Node 模拟环境，`setData` 字节为 JSON 估算，不代表微信实际渲染或真机性能。

调试构建可单独设置 `renderOptimization: { metrics: true }`，并在页面模块加载时设置 `wx.__rnWeappMetrics = (record) => { /* 本地记录 */ }`。记录包括 commit 序列化耗时和节点数、静态岛校验耗时与回退原因、diff 耗时，以及页面/分段 `setData` 次数和 JSON UTF-8 字节估算，不包含文本、样式或数据值；不会自动上传。埋点会增加开销，默认关闭，不能把回调时间当作屏幕绘制时间。

## 浏览器预览构建

配置 `web: true` 或 `web: { outDir: 'dist-web', title: '我的应用' }` 后，CLI 会同时生成可用浏览器打开的 `index.html` 和单文件 `app.js`。小程序与 Web 的输出目录名须在忽略大小写后仍不同。CLI 会检查两个目录是否都可替换，再更新产物。如果更新中途失败，CLI 会尝试恢复原有产物。发布期间每个输出目录都有独立锁，其他使用同一目录的构建会收到错误。进程异常退出后若留下锁，确认发布进程已结束后可删除错误中指明的锁目录。

Web 路由使用 `#/pages/index/index?name=x` 形式的 hash。Web 路由切换会重新挂载页面，返回后页面本地 state 可能重置，不能代替微信页面栈验证。Web 端在 DOM 提交后应用 `TextInput` 的 `autoFocus`、`focus()` 和 `blur()`。Web 开关以 React 提交的 `value` 为准。Web 端暂不支持下拉刷新；`Platform.OS` 目前仍固定为 `weapp`，不会改变 `.weapp.*` 模块解析。

## 组件兼容范围

| React Native 组件 | 微信端行为 |
| --- | --- |
| `View`、`Text` | 原生 `view`、`text`，支持样式、测试 ID、嵌套文本及文本按压。 |
| `Image`、`ImageBackground` | 原生 `image`。支持 `{ uri }`、静态图片导入和 `require()`、`cover`、`contain`、`stretch`、`center` 及加载事件。缩放模式可在属性或样式中设置，属性优先；`repeat`、`none` 等不支持的模式回退到 `cover`。静态资源按内容哈希复制到 `assets/`，布局可通过 `style` 指定尺寸。 |
| `TextInput` | 原生 `input`、`textarea`，支持受控与非受控值、输入和提交事件、焦点、只读及常用键盘配置；`blurOnSubmit={false}` 或 `submitBehavior="submit"` 映射为 `confirm-hold`，多行输入关闭微信默认内边距，内边距完全由 `style` 决定。输入法候选、光标和选择范围仍需平台验证。 |
| `Button`、`Switch`、`ActivityIndicator`、`ProgressBarAndroid` | 原生按钮、开关、进度条及 WXSS 加载动画。 |
| `Pressable` 和四种 `Touchable` | 点击、长按、按压状态、禁用及透明度或背景反馈。Android 水波纹映射为背景高亮。 |
| `ScrollView`、`RefreshControl` | 原生横向或纵向滚动、偏移回调、`scrollTo`、`scrollToEnd` 和纵向下拉刷新。请求偏移与当前输出值相同时（包括初始值），发送值会错开 0.01 以产生数据差异；实际位置可能有微小误差，设备对小数偏移的处理尚需验证。同一轮的多个独立提交会合并，若最终值与上次页面数据相同仍可能没有补丁。 |
| `FlatList`、`SectionList`、`VirtualizedList`、`VirtualizedSectionList` | 数据项、分组、表头表尾、空状态、分隔线和多列通过 `ScrollView` 组合。列表按滚动位置窗口化渲染，用上下占位视图维持估算内容尺寸；支持批量渲染、横向列表、`getItemLayout`、末端回调、可见项回调和 `scrollToIndex` 等引用方法。`inverted` 暂不支持。 |
| `Modal`、`DrawerLayoutAndroid` | 页内遮罩弹层及可通过引用打开和关闭的抽屉。系统返回键、原生弹窗层级和抽屉滑动手势待适配。 |
| `SafeAreaView`、`KeyboardAvoidingView` | 底部安全区 CSS 和键盘高度事件适配。 |
| `InputAccessoryView`、`StatusBar` | 输入工具栏显示为页内区域。状态栏颜色传给微信导航栏接口。 |
| `Dimensions`、`useWindowDimensions`、`PixelRatio` | 读取窗口、屏幕和像素比。微信与 Web 预览均监听窗口 resize，`fontScale` 固定为 1。 |
| `Alert`、`Keyboard`、`Appearance`、`useColorScheme` | 映射微信模态框、键盘高度、深浅色主题及对应监听；多按钮 Alert 使用 ActionSheet 并在提示文案中显示标题和说明。 |
| `Vibration`、`ToastAndroid` | 映射震动及无图标提示。 |
| `AppState` | `currentState` 在微信随应用前后台生命周期更新，无需预先订阅。Web 预览根据标签页可见性更新。支持 `active`、`background` 和 `change` 事件。 |
| `Animated`、`Easing`、`useAnimatedValue` | JS 驱动的数值、插值、派生值、timing/spring/decay、组合动画和动画样式组件。 |
| `Linking`、`Share` | `Linking.getInitialURL` 返回冷启动的微信页面路径及查询参数，`url` 监听在 `wx.onAppShow` 提供入口路径时收到同样格式的值。`Linking.openURL` 返回不支持错误。`Share.share` 会尝试将分享内容复制到剪贴板并提示。 |
| `Image` 静态方法 | 支持 `resolveAssetSource`、`getSize`、`getSizeWithHeaders`、`prefetch`、`queryCache`；尺寸读取使用 `wx.getImageInfo`，支持 Promise 或回调。`getSizeWithHeaders` 的 headers 参数会被忽略，不能传递请求头。 |
| `processColor`、`PlatformColor` | `processColor` 将 hex、rgb(a)、transparent 和少量CSS命名色转为 ARGB 数字；无法识别时返回 `undefined`。`PlatformColor` 是占位对象，对应样式值会被丢弃而不是输出 `[object Object]`。 |
| `AppRegistry`、`BackHandler`、`InteractionManager`、`LayoutAnimation`、`PermissionsAndroid`、`ActionSheetIOS` 等 | 提供 RN 形状的空操作、Promise 或状态实现，便于跨平台代码构建；不改变小程序系统行为。`NativeEventEmitter`、`DeviceEventEmitter` 提供进程内事件。 |

另外，构建可解析 RN 0.88 的 `experimental_LayoutConformance`、`unstable_NativeView`、`unstable_NativeText`、`unstable_VirtualView`、`unstable_VirtualColumn` 和 `unstable_VirtualRow`，以普通布局或全量渲染承载内容。`StyleSheet` 支持 `create`、`flatten`、`compose`、`absoluteFillObject`、基础 Flexbox、尺寸、transform、matrix 和 `transformOrigin`。阴影、`elevation`、`boxShadow`、文字阴影、`fontVariant`、渐变、滤镜、gap、`outline*`、混合模式和逻辑方向属性会转换为 CSS；`elevation` 是近似阴影，逻辑属性按 LTR 映射为 left/right。`Platform.OS` 为 `weapp`，`Platform.Version` 来自微信基础库版本，`select` 依次优先 `weapp`、`native`、`default`。

构建按 `.weapp.*`、`.native.*`、普通扩展名的顺序解析模块。`react-native/Libraries/...` 和 `react-native/src/...` 深导入不会加载 RN 的 Flow 源码：常用内部模块（如 `codegenNativeComponent`、`TextInputState`、`AppContainer`、`PressabilityDebug`、`Platform` 等）显式映射到兼容实现，未知深路径替换为调用时抛错的空实现，并在构建输出一行警告。使用了尚未提供的 `react-native` 顶层导出时构建仍会完成，输出一行缺失导出摘要；缺失绑定在运行时为 `undefined`。深层树按 16 层为边界拆成由 `virtualHost` 自定义组件递归渲染的分段，因此不再限制宿主节点层数；该组件需要基础库 2.11.2 或更高版本。位于分段边界的 `Text` 不能把自定义组件放进 `text`，其更深子孙会合并成纯文本。模板节点定义只生成一次到 `templates/node.wxml`，各页面和分段组件通过 `<import>` 共享。页面首次提交节点树，后续通过 `setData` 更新变化字段，子节点成员或顺序变化时替换对应子列表。同一轮内的多次提交（例如一次选择器查询回调里多个 `onLayout` 各自触发的更新）合并为一次 `setData`：事件分发结束时立即发送，定时器和 Promise 触发的提交在微任务中发送，页面卸载后丢弃。每次 React 提交仍会遍历节点树。分段、`onLayout` 和列表窗口化已在微信开发者工具 2.02.2609250（基础库 3.18.1，iOS 模拟器）用 [`examples/Verify.tsx`](examples/Verify.tsx) 验证：20 层嵌套、跨分段测量、嵌套 `Pressable` 只触发最内层、2000 行 `FlatList` 滚动与 `onEndReached`。自动化工具无法选中 `virtualHost` 分段内部的节点，分段内的点击经组件实例的 `onWeappEvent` 验证，未用真实触摸；真机和 Android 尚未测试。`scroll-view` 默认带 `enable-flex`，且 `View` 默认 `min-width/min-height: 0`，与 React Native 的 Yoga 布局一致。

`View`、`Text`、`Image`、`ScrollView`、`TextInput`、`Pressable` 及 Touchable 系列支持 `onLayout`。首次渲染和测量矩形变化（按两位小数去重）时回调；父节点能在同一次微信选择器查询中测量时，`x`、`y` 相对父宿主节点，否则相对页面 viewport。重新测量发生在相关 React 提交完成渲染后以及窗口尺寸变化时。微信端已知限制：仅由兄弟或祖先布局引起、且节点自身子树没有 React 变化的尺寸变化不会触发重新测量。浏览器端使用 `offset*` 几何值、`ResizeObserver` 和窗口 `resize`；因为宿主视图默认 `position:relative`，`offsetLeft/Top` 通常就是父相对坐标。

`useWindowDimensions` 订阅窗口变化，适合响应式布局。`SafeAreaProvider initialMetrics={initialWindowMetrics}` 使用初始快照完成首屏渲染，挂载后使用实时数据。微信端的旋转行为由模拟 API 测试覆盖，尚未在真机验证。浏览器尺寸变化通过已构建的 Web 预览在 jsdom 验证。[React Native useWindowDimensions](https://reactnative.dev/docs/usewindowdimensions)，[Safe Area Provider](https://github.com/AppAndFlow/react-native-safe-area-context/blob/main/src/SafeAreaContext.tsx)

`AppState` 描述应用前后台，Expo Router 的 `useIsFocused` 描述页面焦点。微信由生成的 `App.onShow` 和 `App.onHide` 维护状态，Web 使用 `document.visibilitychange`。原生 `inactive`、`focus`、`blur` 和 `memoryWarning` 暂未映射。[React Native AppState](https://reactnative.dev/docs/appstate)，[微信 App 生命周期](https://developers.weixin.qq.com/miniprogram/dev/reference/api/App.html)

`scrollToIndex` 和 `scrollToItem` 都支持 `viewPosition` 与 `viewOffset`。正 `viewOffset` 会让目标项沿滚动轴远离可视区域起点。`initialScrollIndex` 会等目标项存在后再执行首次滚动。

列表窗口化先按 `initialNumToRender` 渲染，再根据 viewport 和 `windowSize` 扩展；不可视区域用估算尺寸占位，测量到单元格后修正。尺寸估算只使用当前数据中的行。滚动时复用布局结果并通过二分查找定位窗口。切换滚动轴时使用该轴的视口和滚动坐标，并重新测量行。估算尺寸被实测尺寸纠正时可能出现滚动锚定抖动，固定尺寸列表可用 `getItemLayout` 提供每行的 `length` 与 `offset`。偏移量从数据区起点算起，列表头单独测量。多列与分组列表会分别记录每一行的尺寸，支持包含分隔符的自定义键。相邻偏移量之间的空间计入行占用尺寸，可包含分隔线或留白。`onEndReached` 在 JS 中按估算内容长度计算，不再依赖原生 `scrolltolower`；`scrollEventThrottle` 目前忽略，`minimumViewTime` 和 `waitForInteraction` 可见性配置也忽略。

组件接口、事件及样式采用已测试的兼容子集。`Animated` 使用共享的 JS 帧调度器。动画样式更新会触发 React 渲染，微信端通过 `setData` 发送实际变化。动画组件通过 `AnimatedStyleProp` 接受 `style` 和 `transform` 中的动画节点。每个数值同时由一个动画驱动。启动新动画或调用 `setValue` 会结束旧动画。偏移量独立于动画更新。插值和派生值仅在有监听器时订阅上游值，动画组件卸载时会释放它的监听器。组合动画可以重复启动。再次启动会结束仍在运行的上一轮，并回调 `{ finished: false }`。`parallel` 只在所有子动画完成时返回 `{ finished: true }`。`resetAnimation` 恢复构造时的数值并保留偏移量。`loop` 默认在每轮开始前重置子动画，可用 `resetBeforeIteration: false` 关闭。Expo 原生模块和第三方原生组件属于独立的适配范围。[原型调研](expo-weapp-research/README.md)


`Animated.diffClamp` 累加相邻输入的差值并限制输出，适合滚动标题栏。输入远超上限时，滚动反向仍会立即改变输出。`Animated.event` 按位置读取每个参数，并在更新动画值后调用 `listener`。Showcase 的「动画」页面包含可滚动的折叠标题栏。[React Native Animated](https://reactnative.dev/docs/animated#diffclamp)

## Expo Router

Set `router` in the config to scan an Expo Router app directory into WeChat pages:

```js
export default {
  router: {
    appDir: './src/app',        // required, relative to the config file
    initialRoute: '/',          // optional, default '/'
    tabBar: {                   // optional native mini-program tab bar
      hidden: false,            // true: keep tab pages/switchTab but hide the native bar and render the React tab bar
      color: '#888888',
      selectedColor: '#000000',
      list: [
        { route: '/', text: 'Home', iconPath: './assets/home.png' },
        { route: '/pets', text: 'Pets' },
      ],
    },
  },
};
```

- File conventions follow Expo Router: `(group)` directories are URL-transparent, `[param]` dynamic, `[...rest]` catch-all, a trailing `index` the directory root, `+not-found.tsx` the fallback; layouts nest via `<Slot/>`. Route and `_layout` variants select `.weapp.*`, then `.native.*`, then ordinary files; The scanner skips `*.web/ios/android.*`, test files (including platform variants), other `_`-prefixed files, and `+html/+api/+middleware/+native-intent`.
- Page paths map to `pages/...` (`/pet/[id]` -> `pages/pet/_id_`, `/` -> `pages/index/index`, single-segment routes get a trailing `/index`). Collisions are build errors. Overlapping routes are compared segment by segment from left to right: static before dynamic before catch-all; an explicit object href template identifies its route.
- `expo-router` is auto-aliased to a shim (disable with `shims: { 'expo-router': false }`). Supported: `router.push/replace/navigate/back/canGoBack/dismiss/dismissAll/dismissTo/setParams`, `useRouter`, `useLocalSearchParams`/`useGlobalSearchParams`, `usePathname`, `useSegments`, `useNavigation` (`setOptions` applies `title`/`headerTitle` to the native nav bar), `useFocusEffect`, `useIsFocused`, `Link` (incl. `asChild`), `Redirect`, `Slot`, `Stack`/`Stack.Screen` (title options only), `Tabs`/`Tabs.Screen` (custom `tabBar` prop receives `state`/`descriptors`/`navigation`/`insets` plus the newer `emitter`/`navigateToTab` bottom-tab-bar shape; `emitter.emit({ type: 'tabPress', canPreventDefault: true })` returns an event with `defaultPrevented`; without a custom bar a minimal default bar is rendered), `expo-router/js-tabs`, `SplashScreen`.
- Navigation semantics: `push` -> `wx.navigateTo` (or `redirectTo` at the 10-page stack limit), `replace` -> `wx.redirectTo`, `navigate` pops back only to a registered page instance with matching route and params; navigating to the current page template with different params uses `redirectTo` to apply them. Relative hrefs and global `router.setParams` use the committed foreground page, including in its first layout and passive effects. `useNavigation().setParams` instead updates its calling page instance, even from a background callback. Tab pages use `wx.switchTab` when a native `tabBar` is configured (or configured with `hidden: true`) — query params cannot be passed there and are stashed for an empty initial query or re-applied when the page is shown again. A failed switch discards only its own pending params, not a newer request's. With `hidden: true` the build calls `wx.hideTabBar` and the React tab bar stays mounted, preserving cached tab pages instead of reloading them. Without any tab bar configuration, switching tabs uses `wx.reLaunch` and resets the page stack. Unmatched hrefs navigate to `+not-found` with a `__path` param.
- Limitations: no native stack animations or headers (`headerShown` etc. are ignored — the WeChat native navigation bar stays; set `window.navigationStyle: 'custom'` to hide it globally), `switchTab` drops query strings for other callers. Concurrent `switchTab` requests to the same tab may associate params with the wrong navigation if their success/failure callbacks overlap; wait for one switch to finish before issuing another. External URL scheme registration and `Link` prefetch are unavailable, `Stack.Protected`/`Drawer` unsupported, gestures never fire.
- The web build hosts the same routes: `#/pages/<…>?query` hash paths, `router.push` sets `location.hash`, `replace` uses `location.replace`, `back` uses `history.back`, titles go to `document.title`.

The React Native and Expo Linking APIs expose the generated WeChat entry page path and query. For example, entering `/pages/detail/_id_?id=a%26b` gives Expo Linking the URL `weapp:///pages/detail/_id_?id=a%26b`, which `parse` decodes to `{ id: 'a&b' }`. `weapp:` is a local representation of the entry, and Expo Router handles page navigation separately. Foreground notifications follow WeChat, so resuming into the same path can emit it again. The browser preview has no WeChat entry options and returns `null`. [React Native Linking](https://reactnative.dev/docs/linking), [Expo Linking](https://docs.expo.dev/versions/latest/sdk/linking/), [WeChat entry options](https://developers.weixin.qq.com/miniprogram/dev/api/base/app/life-cycle/wx.getEnterOptionsSync.html)
