# 开源应用导入面与缺口频率

日期：2026-12-03。环境：Darwin 27.2.0 arm64、Node 26.14.0、React 19.3.0、Rolldown 1.2.19。

这是**提取的导入面回归**，不是完整应用迁移认证。保留原有 [PawDays 样本](../test/fixtures/pawdays-surface)及其[历史报告](pawdays-compatibility-report.md)，新增两个具有固定来源的独立开源应用样本。所有操作在临时目录执行，没有上传、发布、支付、请求真实授权或发送消息。

## 来源与范围

| 样本 | 固定来源 | 提取规模（不含 React 和本地导入） | 许可 |
| --- | --- | --- | --- |
| Expo Camera Example | [expo/examples 的 with-camera](https://github.com/expo/examples/tree/32b35603121a8b1a1d0b23bad97cd224116c4893/with-camera)，提交 `32b35603121a8b1a1d0b23bad97cd224116c4893` | 6 条 RN/Expo 导入、13 个绑定、6 个 specifier；2 个类型绑定擦除，11 个运行时绑定 | MIT，2026-present 650 Industries, Inc. |
| Bluesky | [bluesky-social/social-app](https://github.com/bluesky-social/social-app/tree/5a51f1bcb53a1e5d9fcf8e902cd9d1d4e2299888)，提交 `5a51f1bcb53a1e5d9fcf8e902cd9d1d4e2299888` | 6 个文件的 15 条导入、21 个绑定、10 个 specifier；1 个类型绑定擦除。另保留 media-library 的 1 条 re-export、4 个绑定 | MIT，2023–2026 Bluesky Social PBC |

[Camera 来源清单](../test/fixtures/expo-camera-surface/source.json)与 [Bluesky 来源清单](../test/fixtures/bluesky-surface/source.json)逐文件记录上游路径、Git blob、原始导入名称和适配范围。完整上游许可保存在每个样本的 `LICENSE`；测试校验许可的 Git blob hash、逐文件导入清单、导入数量、类型擦除和 re-export，防止提取范围悄悄漂移。React 和追加的测试界面不计入上游 RN/Expo 导入数；namespace 算一个绑定，不按 namespace 中全部导出计数。

2026-12-03 另以只读 GitHub API 按固定提交获取两个许可证及 8 个原始源码文件，逐项验证返回 blob 与本地清单相同，并解析核对所选导入和转导出；没有将完整上游源码复制入仓库。自动测试不联网，后续上游来源变化不会被自动检查；此次核对也不代表完整应用已适配。

Bluesky 的选取文件为 `DebugFieldDisplay.tsx`、`geolocation/device.ts`、`notifications/notifications.ts`、`media/picker.tsx`、`media/manip.ts`、`hooks/useOpenLink.ts`，以及 `media/media-library.ts` 的转导出。仅提取清单内 RN/Expo 导入；不复制其本地业务逻辑、网络服务、登录流程和其他第三方依赖。

## 必须披露的适配

- Camera 的 `@expo/vector-icons/AntDesign`、`/Feather`、`/FontAwesome6` 没有内置 adapter。样本保留三个真实导入，并显式 alias 到调用时抛出 `RNW_CORPUS_ADAPTER_UNAVAILABLE` 的模块，**不伪造图标绘制成功**。这不是安装真实 vector-icons 包后必然无法打包的结论；其原生字体渲染仍需另行验证。
- Camera 的原屏幕不直接复用：微信原始拍照需 `skipProcessing: true`，录制需显式时限，`responsiveOrientationWhenOrientationLocked` 无等价实现。样本不挂载 camera，只展示导入、权限探测和不可用边界；自动权限查询关闭，点击才执行操作。不能据此宣称原应用无需修改或拍摄可用。
- Bluesky 保留 `expo-modules-core.createPermissionHook` 的真实导入，现已解析到内置的 `expo-modules-core` hybrid shim；其余直接导入同样解析到内置已登记 shim。
- 原 Bluesky 还依赖 `@bsky.app/expo-background-notification-handler`、`@bsky.app/expo-image-crop-tool`、`@bsky.app/expo-bluesky-swiss-army`；这些自定义原生包没有复制到样本，不属于已验证范围。chooser 探测使用微信可支持的选项，不复用原裁剪/精确压缩流程。
- 移除 alias 时，完整提取面构建失败；测试还逐个构建每个未登记 specifier，确认未解析模块仍是硬错误。添加 alias 后仅代表**已声明适配的提取面**可构建。用户 alias 不算项目已提供的 shim。

## 当前实测结果

| 样本 | 已声明适配后的实际 CLI 输出 | 缺失导出 | 运行验证 |
| --- | --- | --- | --- |
| Camera | 小程序和 Web；解析 2 个 shim | 0 | VM 权限读取/请求验证真实回调契约；系统可用性与图标替身明确抛错；Web 4 个操作和计数器可用 |
| Bluesky | 小程序和 Web；解析 10 个 shim | 0 | VM 纯文本读写、权限、拍摄取消、`createPermissionHook` 与 11 个非等价接口结果；Web 16 个操作和计数器可用 |
| PawDays | 小程序；解析 23 个 shim | 0 | 原有路由、segment、字体、组件及非等价相册权限错误边界回归保留 |

VM 中 `wx` 是显式 mock，只证明导出、回调和渲染契约，不证明微信系统能力。两份新增 Web 产物还通过真实浏览器运行：Camera 图片加载成功、camera 未挂载，两个计数器均为 `1`；操作结果与各接口的 Web 不可用契约一致；注入的 `wx` 能力接口及 `window.open` 调用数均为 `0`，没有未捕获异常。截图留在本机临时目录，未放入发布包。

**未验证**：完整上游应用、原生图标字体、真实相机/定位/相册、微信分享/通知/认证，以及这两个新样本的开发者工具和真机行为。PawDays 的旧版完整应用结果不得被当前提取面覆盖或改写成通过。

## 缺口报告与频率

构建在输出目录生成 `compatibility-report.json`，记录版本、实际解析的 `shims`、`excludedModules` 和 `missingExports: [{ module, name }]`。小程序和 Web 报告一致；多页面、多平台缺口先去重，不输出本机绝对路径。RN 与已登记 Expo shim 的缺口使用 Rolldown 的 `exporter`/`binding` 字段归属，不猜测警告文本；无关库或用户 alias 的缺失导出继续保留原警告，不伪装成项目 shim 缺口。

```sh
npm run build
work=$(mktemp -d)
cp -R test/fixtures/expo-camera-surface "$work/expo-camera"
cp -R test/fixtures/bluesky-surface "$work/bluesky"
node dist/cli.js "$work/expo-camera/weapp.config.mjs"
node dist/cli.js "$work/bluesky/weapp.config.mjs"
node --import tsx scripts/report-compatibility.ts \
  "camera=$work/expo-camera/dist-weapp/compatibility-report.json" \
  "camera=$work/expo-camera/dist-web/compatibility-report.json" \
  "bluesky=$work/bluesky/dist-weapp/compatibility-report.json" \
  "bluesky=$work/bluesky/dist-web/compatibility-report.json"
```

每个输入必须是 `应用标签=报告路径`；同一应用的小程序、Web、重复构建使用同一标签，最多计一次。`frequency` 表示包含该缺失导出的**独立应用样本数**，降序排列，再按模块/名称排序；不是生态下载量、调用次数或原生能力可用率。样本数量小，不能代表整个 RN/Expo 生态。合成缺口测试使用 `NoSuchExport` 验证 RN 频率 2、Clipboard/Location 各 1，以及默认导出缺口；合成数据不计入真实应用报告。

本轮把 Camera、Bluesky 的双端报告和 PawDays 的实际小程序报告合并：

```json
{ "samples": ["bluesky", "expo-camera", "pawdays"], "missingExports": [] }
```

因此当前**没有真实的缺失导出频率排期项**，不捏造高频 API。`expo-modules-core` 现已内置为混合适配层，下一步兼容工作应继续追踪其余未登记依赖（如 vector-icons 三个入口）和运行时能力差距。通知、分享、浏览器、相册身份与 geocoding 即使导出存在仍会报错，不能被空缺口报告掩盖。

Flow 解析和未解析模块仍终止构建，不用空实现让失败变成绿色。缺口只覆盖静态依赖图中的导入；动态路径、已存在但不可用的导出、权限/隐私准入和原生插件不由这份 JSON 认证。

## 回归门禁

`test/open-source-surfaces.test.ts` 覆盖来源清单、许可、原始解析失败、适配后 CLI 双端构建、报告、VM 与 JSDOM 交互。`test/pawdays-surface.test.ts` 保留原样本并检查报告；`test/pipeline.test.ts` 检查 RN/Expo 缺口归属、重复去重、默认导出、用户 alias、无关库警告与频率脚本输入校验。

本轮 `npm test` 为 536/536 通过，`npm run typecheck` 和 `npm run test:types` 均通过；真实浏览器验证不由 JSDOM 测试替代。
