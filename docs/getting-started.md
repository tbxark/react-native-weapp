# 快速开始：示例与 Showcase

在本仓库根目录运行示例，了解构建产物与微信开发者工具的导入方式。

## 运行看板示例

在仓库根目录执行以下命令。构建需要 Node 20.19+ 或 22.12+，运行时使用 React 19.3.0。

```sh
pnpm install --frozen-lockfile
pnpm run build:example
pnpm test
pnpm run test:types
```

在微信开发者工具导入 `dist-weapp/`。仓库自带的 [构建配置](../weapp.config.mjs) 使用 [看板源码](../examples/Dashboard.tsx)。测试会生成双页工程，并执行编译后的页面代码来验证周期切换、订单筛选和页面卸载。

用 `pnpm run build:components` 构建 [组件示例](../examples/Components.tsx)，在开发者工具导入 `dist-weapp-components/`。示例覆盖本地图片、受控输入、开关、下拉刷新、列表、弹层和抽屉。`pnpm test` 还会执行该产物并核对这些组件的事件和状态更新。

## 组件与功能 Showcase

```sh
pnpm run build:showcase
```

在微信开发者工具导入 `dist-weapp-showcase/`。默认使用游客 AppID；如工具要求真实 AppID，可执行 `WEAPP_APPID=你的AppID pnpm run build:showcase`。Web 预览可执行 `python3 -m http.server 4173 --directory dist-web-showcase`，然后打开 `http://localhost:4173/`。

Showcase 使用 5 个底部 tab（基础、交互、列表、平台、路由），每个 tab 列出示例分类，点击分类进入动态详情页；详情页支持返回、预期说明和正常/异常标记。底部 tab 在同一个微信页面内切换，而不是切换 tab 页面，避免首次进入某个 tab 时整页重建造成的白屏。标记按分类保存在隔离的 AsyncStorage 键中，微信端跨页面和重启保留，Web 预览使用内存；详情页可重置本分类标记。回调发生不等于视觉或真机表现通过，建议在微信开发者工具和 iOS/Android 真机分别检查。

- 「交互 → 输入」包含预约选择器，可修改日期和时间、锁定和重置。微信端还可检查取消回调。
- 「平台 → 设备与生态」可加载手动输入的 HTTPS 图片，查看微信临时文件地址和独立的图片加载结果。微信要求配置下载域名。
- 「路由 → 路由」可读取微信冷启动和最近前台入口，并在两端测试中文、空格和分隔符的链接编码。

剪贴板、震动、文件和相册等有副作用或需要权限的操作只在点击后触发；存储示例仅读写自身测试键，不会清空用户数据。文件和图片处理示例仅创建专用测试文件，并提供删除按钮。Web 是本库的微信兼容层预览，并非 React Native Web，微信专有能力和下拉刷新在 Web 不可用。
