# Expo 生态包 shim

构建默认把常见 Expo/RN 生态包自动替换为小程序实现（`shims` 配置，默认 `true`；`shims: false` 全部关闭 shim，`shims: { 'expo-image': false }` 关闭单个）。优先级：用户 `alias` > shim > 排除规则 > 原包；关闭 shim 不会关闭默认排除。只有显式列出的 specifier 会被替换，包含 `expo-file-system/legacy`、`expo-router/js-tabs` 和 `expo-router/entry`；其他子路径不自动匹配。`expoConfig` 可传配置对象、`{ expo: ... }` 对象，或对应的 JSON 文件路径；未配置时读取 `<configDir>/app.json` 或其父目录 `app.json` 的 `expo` 字段，微信与兼容层 Web 均注入该编译期常量。`window.navigationStyle === 'custom'` 决定 safe-area 顶部 inset 是否包含状态栏。

| 包 | 微信端映射与已知差距 |
| --- | --- |
| `expo` | `registerRootComponent`/`reloadAppAsync` 为空操作，`isRunningInExpoGo()` 为 false。`expo/<subpath>` 导入替换为调用时抛错的桩。 |
| `expo-asset` | 已打包资源直接可用。微信网络资源通过 `wx.downloadFile` 下载，`localUri` 指向临时文件，相同 URL 的并发下载共用请求。`useAssets` 返回加载结果或错误，以首次渲染的资源列表为准。浏览器预览沿用资源 URL。 |
| `expo-constants` | `expoConfig` 来自编译期注入；`statusBarHeight` 读 `wx.getWindowInfo`；其余为静态占位。 |
| `expo-clipboard` | `getStringAsync`/`setStringAsync` 映射 `wx.getClipboardData`/`wx.setClipboardData`，只支持纯文本，写入仅在原生成功回调后返回 true。`hasStringAsync` 实际读取文本并判断非空，不是无读取的类型检测。HTML、敏感内容保护、图片、类型化 URL、同步写入和监听订阅会报错；不会静默降级或模拟成功。`isPasteButtonAvailable` 为 false，PasteButton 不渲染。Web 预览和缺失 wx API 均报错，真机未验证。 |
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
| `expo-router` | 文件路由由构建期扫描；`Slot`、`Stack`、`Tabs`、导航与参数 hooks 映射为小程序页面及兼容层 Web 路由，不提供原生导航动画。完整范围见 [Expo Router](expo-router.md)。 |
| `expo-router/js-tabs` | 复用兼容层 `Tabs`，不是原生 tab navigator。 |
| `expo-router/entry` | 空入口模块；实际页面入口由构建管线生成。 |
| `expo-linking` | `getInitialURL` 和 `parseInitialURLAsync` 读取冷启动入口。`getLinkingURL`、`useLinkingURL`（含 `useURL` 别名）及 `url` 监听读取前台入口。入口编码为 `weapp:///pages/…?query`。`createURL` 将参数追加到现有查询中并保留片段，`parse` 执行解码。`openURL` 返回不支持错误。 |

默认排除（用户 `alias` 同名片优先）：`expo-widgets`、`@expo/ui`、`expo-build-properties`、`expo-dev-client`、`expo-dev-launcher`、`expo-dev-menu`、`expo-updates` 及 `expo/` 子路径，这些导入替换为「调用时才抛错」的桩模块。图片资产复制到 `assets/` 并以 URL 字符串导出；`.ttf/.otf/.woff/.woff2` 字体文件内联为 base64 data URI（大字体注意包体积，超过 200KB 会有构建警告）。

日期与时间选择器使用设备本地时区，日期选择保留原来的时刻，时间选择保留原来的日期。选值回调提供 `Date`、毫秒时间戳及 UTC 偏移分钟数。可运行 [`examples/Verify.tsx`](../examples/Verify.tsx) 查看控件和事件。[React Native DateTimePicker](https://github.com/react-native-datetimepicker/datetimepicker)，[微信 picker](https://developers.weixin.qq.com/miniprogram/dev/component/picker.html)

使用 `await Asset.fromURI(url).downloadAsync()` 后，可将返回对象的 `localUri` 传给图片或文件 API。微信要求 HTTPS 下载域名在白名单中，临时文件由平台管理，跨会话使用需要另存。失败时 Promise 拒绝，同一 Asset 可重试。构建内的图片与字体仍可离线加载。[Expo Asset](https://docs.expo.dev/versions/latest/sdk/asset/)，[微信 downloadFile](https://developers.weixin.qq.com/miniprogram/dev/api/network/download/wx.downloadFile.html)

## 文本剪贴板

```ts
import * as Clipboard from 'expo-clipboard';

try {
  await Clipboard.setStringAsync('待复制的普通文本');
  const text = await Clipboard.getStringAsync();
} catch (error) {
  // 应用应向用户展示不可用或操作失败，而不是继续显示复制成功。
}
```

`setStringAsync` 等待微信 success 才返回 true；fail 的原始对象和同步异常直接拒绝 Promise，不缓存复制内容，不把拒绝访问转换为空字符串/false。成功返回空字符串是有效结果；`hasStringAsync` 每次重新调用读取接口，只判断文本长度，不检测图片/HTML 等类型，也不等价于系统的无读取剪贴板探测。建议仅在用户明确操作时读写，不把账户令牌等秘密放入普通系统剪贴板。

2026-12-03 核对 [Expo Clipboard](https://docs.expo.dev/versions/latest/sdk/clipboard/)、[wx.setClipboardData](https://developers.weixin.qq.com/miniprogram/dev/api/device/clipboard/wx.setClipboardData.html) 和 [wx.getClipboardData](https://developers.weixin.qq.com/miniprogram/dev/api/device/clipboard/wx.getClipboardData.html)：微信读写从基础库 1.1.0 支持，写入成功会显示平台“内容已复制”提示 1.5 秒；shim 不隐藏该提示。只接受默认格式或 `StringFormat.PLAIN_TEXT`，不将 HTML 静默转换为纯文本。Expo 的 `android.isSensitive: true` 没有等价微信保护，必须在写入前报错；false 可用于普通文本。

图片、类型化 URL 与监听没有等价映射，调用抛出/拒绝带 `ERR_CLIPBOARD_UNAVAILABLE` 的错误；URL 字符串可由调用方明确选择普通文本写入，但 `setUrlAsync` 不冒充设置系统 URL 类型。旧同步 `setString` 抛错，改用异步方法。`isPasteButtonAvailable` 为 false，`ClipboardPasteButton` 按 Expo 不可用约定不渲染，不触发粘贴回调。`removeClipboardListener` 只调用传入订阅的 `remove()`，不会创建虚假订阅。

Web 预览明确拒绝所有剪贴板读写，即使存在注入的 wx 也不调用；不会访问浏览器系统剪贴板或使用内存数据冒充成功。缺失对应 wx 方法同样拒绝。应用可用 `alias` 显式接入自己的浏览器适配，或按包关闭 shim。单测与编译后 Node VM 用 fake wx 验证映射、失败及敏感写入阻断，真实微信权限/平台提示/系统剪贴板行为仍 **未验证**；不以模拟数据替代真机验证。

2026-12-03 验收：Node v26.14.0 下 `npm test` 388/388、`npm run typecheck` 通过；真实浏览器预览逐项点击读取、写入、非空检查、敏感写入、HTML、图片、类型化 URL、监听均报告不可用，注入的 wx 调用数为 0，无浏览器异常。构建集成覆盖 shim 关闭和用户 alias 优先。未读写本机真实系统剪贴板。
