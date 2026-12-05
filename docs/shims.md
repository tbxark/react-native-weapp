# Expo 生态包 shim

构建默认把常见 Expo/RN 生态包自动替换为小程序实现（`shims` 配置，默认 `true`；`shims: false` 全部关闭 shim，`shims: { 'expo-image': false }` 关闭单个）。优先级：用户 `alias` > shim > 排除规则 > 原包；关闭 shim 不会关闭默认排除。只有显式列出的 specifier 会被替换，包含 `expo-file-system/legacy`、`expo-router/js-tabs` 和 `expo-router/entry`；其他子路径不自动匹配。`expoConfig` 可传配置对象、`{ expo: ... }` 对象，或对应的 JSON 文件路径；未配置时读取 `<configDir>/app.json` 或其父目录 `app.json` 的 `expo` 字段，微信与兼容层 Web 均注入该编译期常量。`window.navigationStyle === 'custom'` 决定 safe-area 顶部 inset 是否包含状态栏。

| 包 | 微信端映射与已知差距 |
| --- | --- |
| `expo` | `useEvent`/`useEventListener` 订阅支持的媒体事件并清理监听；`registerRootComponent`/`reloadAppAsync` 为空操作，`isRunningInExpoGo()` 为 false。`expo/<subpath>` 导入替换为调用时抛错的桩。 |
| `expo-modules-core` | 提供 `NativeModule`、`EventEmitter`、`CodedError`、`UnavailabilityError`、`registerWebModule`、`requireNativeModule`、`requireOptionalNativeModule`、`createPermissionHook`、`SharedObject`/`useReleasingSharedObject` 与 `Platform`；未注册模块在 `requireNativeModule` 时显式抛 `UnavailabilityError`。 |
| `expo-asset` | 已打包资源直接可用。微信网络资源通过 `wx.downloadFile` 下载，`localUri` 指向临时文件，相同 URL 的并发下载共用请求。`useAssets` 返回加载结果或错误，以首次渲染的资源列表为准。浏览器预览沿用资源 URL。 |
| `expo-constants` | `expoConfig` 来自编译期注入；`statusBarHeight` 读 `wx.getWindowInfo`；其余为静态占位。 |
| `expo-clipboard` | `getStringAsync`/`setStringAsync` 映射 `wx.getClipboardData`/`wx.setClipboardData`，只支持纯文本，写入仅在原生成功回调后返回 true。`hasStringAsync` 实际读取文本并判断非空，不是无读取的类型检测。HTML、敏感内容保护、图片、类型化 URL、同步写入和监听订阅会报错；不会静默降级或模拟成功。`isPasteButtonAvailable` 为 false，PasteButton 不渲染。Web 预览和缺失 wx API 均报错，真机未验证。 |
| `expo-location` | 前台权限读取/申请基于 `wx.getSetting`/`wx.authorize`，不返回固定 granted。单次定位明确请求 WGS84，高精度为尽力请求；海拔基准/航向未知时为 null，时间戳为收到结果的时间。持续监听共享前台定位与 WGS84 重新读取，要求独占微信持续定位生命周期；原生间隔、后台任务、地理编码、航向和 provider 详情报错。需显式声明隐私接口/用途并完成微信后台准入，Web 拒绝定位；真机未验证。 |
| `expo-font` | `loadAsync`/`useFonts` 走 `wx.loadFontFace`（`global: true`）；本地 `.ttf/.otf/.woff/.woff2` 字体在打包时内联为 base64 data URI（已验证 `wx.loadFontFace` 拒绝包内路径、接受 data URI），远程 URL 字体直传。Web 预览通过 `FontFace` 加载并注册字体。同名字体共享进行中的请求，失败可重试。`loadAsync` 会在失败时拒绝，`useFonts` 返回 `[false, error]`。卸载在 Web 会移除已注册的字体，在微信仅清除 shim 的加载记录。 |
| `expo-haptics` | impact/selection 映射 `wx.vibrateShort`（Soft→light、Rigid→heavy），Error 通知映射 `wx.vibrateLong`。 |
| `expo-localization` | 语言来自 `wx.getAppBaseInfo().language`；日历时区用 `Intl`；`measurementSystem` 固定 metric。 |
| `expo-status-bar` | `StatusBar`/`setStatusBarStyle` 映射 `wx.setNavigationBarColor`；hidden/translucent 等为空操作。 |
| `expo-splash-screen` | 全部为空操作（小程序无启动屏概念）。 |
| `expo-system-ui` | `setBackgroundColorAsync` 调 `wx.setBackgroundColor` 并记忆颜色。 |
| `expo-glass-effect` | `GlassView`/`GlassContainer` 透传为普通 `View`，液态玻璃能力查询返回 false。 |
| `expo-linear-gradient` | 按 start/end 向量计算 CSS 角度，渲染为 `backgroundImage` 渐变。 |
| `expo-image` | `contentFit` 映射小程序 image mode，事件 reshape；prefetch/缓存清理为占位实现。 |
| `expo-av` | 旧版 Audio.Sound 基于 InnerAudioContext；Video 基于原生 video。异步播放/暂停/seek 等待真实事件，单位为毫秒；卸载释放上下文并拒绝待处理操作。录音、系统音频策略、后台播放及 Web 音频报错；微信真机未验证。 |
| `expo-video` | SDK 58 VideoView/createVideoPlayer/useVideoPlayer 使用原生 video，Web 使用 HTML video。时间为秒，metadata 不表示 readyToPlay。每个 player 同时仅一处挂载，微信限定当前 Page 且不跨 segment。PiP、AirPlay、DRM、缓存、音轨枚举、精确缓冲位置和独立音量不可用；微信真机未验证。 |
| `expo-sharing` | 系统跨应用分享与 incoming-share intent 没有等价微信能力；isAvailableAsync 为 false，其余读写/hook 报错。不以微信聊天文件转发冒充系统分享。 |
| `expo-web-browser` | 系统浏览器、Custom Tabs 和认证会话均报错；不打开未声明的 web-view、不伪造 opened/redirect/success，Web 预览也拒绝。 |
| `expo-media-library` | SDK 58 根入口类式 Asset/Album/Query 没有等价微信系统媒体 ID，构造/查询/创建报错；只支持显式 write-only 权限，根入口旧 saveToLibraryAsync 仍报错。 |
| `expo-media-library/legacy` | write-only 权限映射 scope.writePhotosAlbum；saveToLibraryAsync 保存已解析微信本地/临时图片或 mp4，等待真实 success。相册读取/枚举、创建带 ID 的 Asset、删除修改、订阅及 Web 操作报错；isAvailableAsync 为 false，真机未验证。 |
| `expo-notifications` | 推送 token、系统通知权限、调度、badge、channels、任务与监听均报错；微信模板订阅不是 Expo 权限或 push token。常量保留，不伪造成功、空通知数组或后台任务。 |
| `expo-camera` | 原生 camera 嵌入式预览，不以系统选择器冒充；限定当前 Page 唯一、已就绪且不跨 segment 的相机。相机/麦克风权限读取 scope 与微信 APP 状态。原始拍照需显式 skipProcessing，录像需显式 1–300 秒上限；压缩/旋转裁剪、暂停、扫码、焦距和镜头枚举报错。Web 拒绝相机及权限操作；真机和上下文绑定未验证。 |
| `expo-image-picker` | `wx.chooseMedia` 系统相册/拍摄选择器，支持图片/视频、相机朝向及显式 3–60 秒视频录制上限；不是嵌入式相机预览。相机权限查询 scope 与微信 APP 系统权限，不固定 granted；相册仅能映射显式 write-only，读权限报错。编辑、Live Photos、EXIF/base64、精确压缩及原生外观选项报错。图片尺寸/格式从 getImageInfo 尽力读取，视频尺寸来自微信；原始文件名未知为 null，未核实单位的视频时长省略。Web 拒绝操作，真机未验证。 |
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

## 构建期缺口报告

每次成功构建在小程序和 Web 输出目录生成相同的 `compatibility-report.json`，包括实际使用的 shim、排除模块与 `{ module, name }` 缺失导出清单。清单来自 Rolldown 的 `shimMissingExports` 诊断字段，不从警告文案猜测；React Native 和已启用 shim 的缺口分别汇总，同名导出不会混淆。用户 alias 和其他依赖的警告保留原样，不误标为本项目 shim 缺口。多页面和双平台构建在清单内去重，不包含绝对本地路径。

仓库脚本按独立应用标签统计频率，同一应用的 Web/微信输出或重复路径只计一次：

```sh
node --import tsx scripts/report-compatibility.ts \
  app-a=/path/to/app-a/dist-weapp/compatibility-report.json \
  app-a=/path/to/app-a/dist-web/compatibility-report.json \
  app-b=/path/to/app-b/dist-weapp/compatibility-report.json
```

频率是“有此缺失导出的应用样本数”，不是用户规模、调用次数或整个生态的流行度。导出存在但调用拒绝的能力不属于缺失导出，须同时阅读上表和能力边界；报告为空不表示原生能力可用、完整应用可移植或真机已验证。Flow 包和 unresolved import 仍为构建硬错误，不会被报告机制掩盖。

两个固定来源的开源应用提取面、原始解析失败及真实浏览器结果见[开源导入面与频率报告](open-source-compatibility-report.md)。当前三份真实应用报告没有缺失导出；未登记依赖和已导出但不可用的能力另行记录，不计作已支持。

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

## 分享、浏览器、媒体库与通知

这些 shim 的 root 导入面按 Expo SDK 58 核对，不能把“能够编译导入”解释为系统能力可用。不支持的异步函数拒绝 Promise，同步函数和 hook 抛错，分别带 ERR_SHARING_UNAVAILABLE、ERR_WEB_BROWSER_UNAVAILABLE、ERR_MEDIA_LIBRARY_UNAVAILABLE、ERR_NOTIFICATIONS_UNAVAILABLE；在模块顶层调用同步不支持的方法会阻断模块加载，应移到可处理失败的业务入口。普通错误边界只能捕获渲染/hook 错误，不能代替 Promise catch。

### 系统分享和浏览器认证

`expo-sharing.isAvailableAsync()` 始终为 false。shareAsync 不自动调用 wx.shareFileMessage：Expo 打开跨应用系统 action sheet，而微信仅把本地文件转发到微信聊天（2.16.1+，必须由点击触发），没有相同的目标应用选择或 incoming-share intent。getSharedPayloads、getResolvedSharedPayloadsAsync、clearSharedPayloads、useIncomingShare 拒绝，不返回虚假空数据、不删除任何本地文件。确实需要微信聊天转发的应用应显式使用微信原生接口并接受其限制，不能由 shim 静默缩窄分享范围。

`expo-web-browser` 的 openBrowserAsync、openAuthSessionAsync、dismiss、warmUp/coolDown、Custom Tabs 查询和 maybeCompleteAuthSession 全部不可用；web-view 需业务域名配置和独立页面，不能提供 Safari/Chrome 或认证会话的 cookie、回调与关闭语义。Web 预览也不偷偷 window.open 或跳转，不读取认证 URL、不伪造 token、redirect 或 success。需要 OAuth 的应用应在自己的服务端与明确支持的客户端流程中实施校验，不将微信 login code 当成 OAuth browser result。

### 媒体库写入与真实权限

SDK 58 `expo-media-library` 根入口改为 Asset/Album/Query；旧 saveToLibraryAsync 等根入口函数在上游也抛出弃用错误。微信保存接口不返回可枚举系统媒体 Asset ID，因而根入口 Asset.create() 不能先保存再构造假 Asset。所有系统相册枚举、查询、元数据、favorite、删除/移动/album 管理、增量订阅、limited picker 均明确拒绝；新旧 MediaType 常量分别保留 IMAGE='image' 与 photo='photo'，不混淆 API 版本。

```ts
import { getPermissionsAsync, requestPermissionsAsync } from 'expo-media-library';
import { saveToLibraryAsync } from 'expo-media-library/legacy';

let permission = await getPermissionsAsync(true);
if (permission.status === 'undetermined') permission = await requestPermissionsAsync(true);
if (permission.granted) await saveToLibraryAsync(imagePickerAsset.uri);
```

get/requestPermissionsAsync 必须显式 writeOnly=true，只读取/申请 scope.writePhotosAlbum；默认读权限、granularPermissions 拒绝。usePermissions 支持 `{ writeOnly: true, get: false }` 后手动调用 get/request，默认只读状态，不自动弹窗；denied 不反复 authorize、不自行打开设置。授权返回后重新读取核验，保留原始原生失败。不返回 accessPrivileges='all'，scope 不能证明微信 APP 的系统权限、隐私准入或相册读权限。legacy isAvailableAsync 为 false，表示完整媒体库不可用，不代表这个写入子集必然不可用。

仅 `/legacy` saveToLibraryAsync 可保存已有微信本地/临时文件：支持 wxfile://tmp/、wxfile://usr/、开发者工具的 http(s)://tmp/ 或 usr/，以及 /tmp/、/usr/ 路径；图片扩展名 jpg/jpeg/png/webp/gif/bmp 交由真实图片保存 API 验证，mp4 交由视频保存 API（仅支持 mp4）。扩展名只是选择底层接口，不保证文件格式有效。其他文件格式、无扩展名、网络 URL、foreign file://、query/fragment 路径拒绝，不下载或转换文件、不修改原文件。Promise 仅在 wx.saveImageToPhotosAlbum/saveVideoToPhotosAlbum success 后返回 void，原生失败保持原对象；不从命令返回值推断保存成功。两接口均起于 1.2.0，需要 writePhotosAlbum scope；真实相册、格式、隐私和系统权限均 **未验证**。

### 订阅消息不是 Expo 推送

`expo-notifications` 保留 SDK 58 常量，但 getDevicePushTokenAsync/getExpoPushTokenAsync、通知/精确闹钟权限、schedule/cancel、badge、channels/groups/categories、后台任务和所有监听均拒绝；不返回空通知、null response、假的取消成功或订阅句柄。微信 wx.requestSubscribeMessage 需要业务模板 ID、用户点击/支付后的明确选择，并按每个 ID 返回 accept/reject/ban/filter 或语音/强提醒订阅的 acceptWithAudio/acceptWithAlert；这不是设备 push token，也不是全局 granted。消息由自己的服务端在模板、次数和类目限制内发送，不由客户端持有服务端密钥或调用 Expo push 服务。应用需要使用微信专用订阅流程，不能把 Expo requestPermissionsAsync 静默改造成模板订阅。

2026-12-03 验收：Node v26.14.0 下 `npm test` 531/531、`npm run typecheck`、`npm run test:types` 通过。单测与编译 VM 覆盖新旧根入口、实际 write-only 权限状态及重新核验、保存等待 success、原生失败对象、不支持输入在调用前拒绝、alias 优先和按包关闭。真实浏览器逐项点击 17 个分享/认证/通知/媒体库操作，分别返回 false 或明确的不可用错误；自动权限 hook 进入独立错误边界，普通计数按钮仍可使用，注入 wx 与 window.open 调用数均为 0，无全局浏览器异常，仅保留一条预期捕获错误。没有实际系统分享、OAuth、通知投递或相册读写；微信真机保存、文件格式、隐私准入和设备系统权限仍 **未验证**。微信专用模板订阅与页面分享另见原生能力，不由这些 Expo shim 冒充实现。

依据：[Expo SDK 58 Sharing](https://github.com/expo/expo/blob/sdk-58/packages/expo-sharing/src/Sharing.ts)、[WebBrowser](https://github.com/expo/expo/blob/sdk-58/packages/expo-web-browser/src/WebBrowser.ts)、[MediaLibrary root](https://github.com/expo/expo/blob/sdk-58/packages/expo-media-library/src/index.ts)、[legacy 保存](https://github.com/expo/expo/blob/sdk-58/packages/expo-media-library/src/legacy/MediaLibrary.ts)、[Notifications root](https://github.com/expo/expo/blob/sdk-58/packages/expo-notifications/src/index.ts)、[微信文件转发](https://developers.weixin.qq.com/miniprogram/dev/api/share/wx.shareFileMessage.html)、[图片保存](https://developers.weixin.qq.com/miniprogram/dev/api/media/image/wx.saveImageToPhotosAlbum.md)、[视频保存](https://developers.weixin.qq.com/miniprogram/dev/api/media/video/wx.saveVideoToPhotosAlbum.md)。

## 音视频播放

`expo-av` 适配的是旧版（SDK 54 源码）接口，不代表 SDK 58 仍提供此原生包；新视频接口按 SDK 58 `expo-video` 核对。两者单位不同：AV status/position/duration 为毫秒，VideoPlayer 为秒。只接受已解析字符串 URI 或 `{ uri }`；数字 require asset、DRM、请求 headers、持久缓存、媒体元数据/原生 source 处理和强制流格式报错，不绕过域名和平台编码限制。

```tsx
import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';

const player = useVideoPlayer(videoUri, player => {
  player.loop = true;
  player.play();
});
const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
<VideoView player={player} nativeControls style={{ width: 300, height: 180 }} />;
```

- 微信 VideoView/AV Video 必须位于当前活动 Page、可见且不跨 rn-segment。createVideoContext 只传 video 的唯一 id，不假设 Page 可以作为官方的自定义组件参数。每个 player 同时仅一处挂载；不同 player 可以分别挂载。微信最低基础库 2.12.0（metadata 2.7.0，seekcomplete 2.12.0）；基础库版本及平台由 getAppBaseInfo/getDeviceInfo 或旧版 getSystemInfoSync 实际读取，信息缺失时拒绝。
- setup 中的 play 在挂载并收到 metadata 后才发出原生命令。metadata 只更新时长/尺寸，**不**生成 playing=true 或 readyToPlay；playing/status 由 play/pause/ended/waiting/error 更新。自动播放可能被平台策略拒绝；HTML play Promise 拒绝也报告错误。
- 支持 loop、muted、play/pause/replay/seekBy、currentTime 及限定倍速 0.5/0.8/1/1.25/1.5/2；独立音量不具备微信映射（只接受默认 1），不承诺原生音高策略。currentTime getter 在 seek 后仍返回已观察的位置，不以目标位置假冒完成。Android seekcomplete.position 为毫秒、iOS 为秒；未知平台不能可靠换算，拒绝待处理 seek。
- VideoPlayer `timeUpdateEventInterval` 默认 0，不生成事件；设置正值仅节流真实 timeupdate，不创建计时器冒充媒体进度。微信 progress 的 buffered 是百分比，不能转成已缓冲秒数；bufferedPosition 为 -1，AV 不提供 playableDurationMillis。
- 支持 statusChange、playingChange、timeUpdate、playToEnd、sourceChange、mutedChange。音轨/字幕/视频轨道枚举与选择、sourceLoad 的轨道列表、playbackRateChange 原生确认、直播时间、缩略图、PiP、AirPlay、后台通知及系统音频策略均报错，不伪造空轨道或已完成事件。
- useVideoPlayer 负责卸载 release；createVideoPlayer 必须由调用方 release。视图卸载暂停并解除绑定，待处理操作拒绝，迟到旧源或旧宿主事件不会改变新源状态；HTML 先前播放被暂停中断的迟到拒绝不会污染后续播放。无视图时没有等价的预加载或纯音频视频播放，replaceAsync 只更换源、不证明加载完成。可用独立错误边界隔离不支持的 props。

旧版 AV Video 支持 ref 的 getStatusAsync、setStatusAsync 及 play/pause/stop/replay/seek、循环/静音/进度间隔。loadAsync 对已解析 URI 接受默认 downloadFirst 参数，它不触发 Asset 预下载；未解析数字资产和原生 Asset 处理不支持。metadata 到达时才报告加载了源，但不承诺首帧或无缓冲播放。onReadyForDisplay、Expo poster overlay、seek tolerance、音高纠正和底层 setNativeProps 不等价，报错。异步播放/暂停/seek/全屏等待对应真实事件；同时只接受一个操作。ended 仅一次回调带 didJustFinish=true。全屏只报告 DID_PRESENT/DID_DISMISS，不编造 WILL 事件；实际原生 UI 和方向差异未验证。

Audio.Sound 使用一个独立 InnerAudioContext，不偷偷下载资产。字符串或 `{ uri }` 接受默认 downloadFirst；Asset 必须已有真实 localUri，未下载 Asset 只有显式 downloadFirst=false 才直接使用 URI。loadAsync 等待 canplay，播放/暂停/停止/seek 等待对应事件；已观测到目标播放/暂停状态的无 seek 操作可直接返回现有状态，不等待重复事件；读取真实 duration/currentTime/buffered 后转换为毫秒，shouldPlay 为请求意图、isPlaying 为真实事件状态。静音保留单独 volume 并恢复，基础库音频倍速范围与视频不同。unloadAsync 解除监听并 destroy；错误、卸载和替换拒绝旧操作，不能用已返回的命令伪造媒体成功。录音/录音权限、setAudioModeAsync、setIsEnabledAsync、后台模式、耳机路由、ducking、silent-switch 和采样均不可用；不把已废弃的 obeyMuteSwitch 属性冒充 per-instance 音频策略。

Web 视频由当前 mountDom 拥有的 HTML video 播放，不访问注入的 wx；媒体 DOM 事件转换后进入相同状态机，播放策略、资源/编码和 fullscreen 失败保留实际错误。Web 音频明确拒绝，无内存假播放器。原生 video 禁用系统 PiP、后台播放按钮和投屏按钮，避免微信默认启用与 Expo 非等价能力混淆。微信同层渲染始于 2.4.0；原生控件、全屏、遮罩、overflow/z-index、页面切换和音频系统中断均 **未验证**，不能用 Node/浏览器的结果代替真机数据。

公开 RN/wx 导出未增加；shim 使用上游 Expo 包类型，`types/index.d.ts` 无新导出。宿主白名单、所有深度 WXML 和 Web video 映射由防漂移测试覆盖。

2026-12-03 验收：Node v26.14.0 下 `npm test` 522/522、`npm run typecheck`、`npm run test:types` 通过。单测和编译 VM 覆盖真实事件确认、毫秒/秒转换、现代/旧版系统信息、Page/segment 归属、换源/卸载/迟到回调、InnerAudioContext 监听与 destroy，以及 shim 关闭和 alias 优先。实际浏览器使用本地 H.264 视频及支持 Range 的临时服务器，验证播放/暂停、2 秒 seek、静音、1.5 倍速、ended、快速播放后暂停、缺失资源错误及恢复、视图卸载后重新挂载、AV 毫秒状态和全屏进入/退出及重复请求；Web 音频和缓存明确拒绝，注入 wx 调用数为 0，普通计数按钮仍可使用。浏览器仅记录主动请求缺失视频的预期 404，无全局运行时异常。没有使用本机真实麦克风或系统音频策略；微信原生音视频、控件、同层叠层和系统中断仍 **未验证**。

## 相机与系统媒体选择

`expo-image-picker` 的 `launchCameraAsync` 打开微信系统拍摄界面，`launchImageLibraryAsync` 打开系统相册；它们不是 `CameraView`。`expo-camera` 的 `CameraView` 则生成真正的 WXML `camera`，提供受限预览、原始拍照和有时限录像，不会以选择器代替预览。

### 权限与隐私

相机权限同时读取 `getSetting().authSetting['scope.camera']` 与 `getAppAuthorizeSetting().cameraAuthorized`；麦克风使用 `scope.record` 与 `microphoneAuthorized`。仅两者明确授权才为 granted，任一拒绝为 denied，未知或系统尚未决定为 undetermined。申请仅对未决定的 scope 调用 authorize，并重新读取核验；已拒绝时不会反复弹窗，也不以启动相机来偷偷申请系统权限。缺失/异常权限数据报错。

权限 hook 默认查询、不自动请求；`{ get: false }` 关闭初始查询，仍可手动使用返回的 get/request。自动查询错误抛给 React 错误边界，建议用独立边界包裹媒体功能。`getMediaLibraryPermissionsAsync(true)` / `requestMediaLibraryPermissionsAsync(true)` 仅表示微信 `scope.writePhotosAlbum` 的 write-only 状态，不证明相册读权限或完整系统访问；默认读权限请求报错，不伪造 `accessPrivileges: 'all'`。

微信隐私指引、接口准入与设备系统权限是独立条件；开发者须按实际业务在微信后台声明并完成准入。系统选择器的授权流程也不能证明嵌入式相机已经获准。Web/Node 不模拟授权；Web 编译即使配置 `define.__RN_WEAPP_WEB__ = false` 或注入 wx 也拒绝媒体调用。

### 系统选择器的选项和结果

- 图片默认单选；支持 `mediaTypes: ['images', 'videos']`，不支持 Live Photos。相册多选依据实际基础库版本限制为 9 个或 20 个（2.25.0+）；`selectionLimit: 0` 使用对应上限，超限报错而非静默截断。混合多选只在现代基础库映射 `mix`。
- 相机朝向支持 `cameraType: 'back' | 'front'`。含视频的拍摄必须显式设置 `videoMaxDuration: 3..60` 秒；Expo 默认 0 表示无限，而微信默认 10 秒，不能静默替代。相册不通过录制上限裁剪视频。
- 请求原图；`quality: 1` 可用，连续压缩质量不等价。编辑、裁剪形状/比例、EXIF/base64、排序、原生外观、视频编码质量、representation mode、legacy 与网络下载选项报错。
- 图片尺寸和 MIME 从 getImageInfo 尽力读取；视频尺寸/字节数使用微信结果。未知尺寸为 0，未知类型为 null，原始文件名和 assetId 为 null。图片 duration 为 null；微信视频 duration 文档没有明确单位，因此省略，不能把秒数冒充 Expo 毫秒数。MIME 不从临时文件扩展名猜测。
- 仅明确的选择器取消（errno 1 或精确旧版 cancel 消息）返回 `{ canceled: true, assets: null }`；权限/隐私拒绝和原生失败保留原始错误，Android pending-result 恢复报错。

### 嵌入式相机的约束

```tsx
import { Camera, CameraView, useCameraPermissions } from 'expo-camera';

// 权限未获准时展示说明/请求按钮，不渲染 CameraView。
// 等待 onCameraReady 后才使用 ref；前置镜像默认 false。
<CameraView ref={cameraRef} facing="back" mode="picture" onCameraReady={onReady} />;
await cameraRef.current.takePictureAsync({ skipProcessing: true, quality: 1 });
// 录像另用 mode="video"，先核验 Camera 的相机与麦克风权限。
const result = cameraRef.current.recordAsync({ maxDuration: 30 });
cameraRef.current.stopRecording();
await result;
```

限定当前活动 Page 中唯一、可见、已就绪且不在 rn-segment 内的相机；跨页面、卸载后、隐藏及深层 segment 的 ref 调用拒绝。createCameraContext 的官方签名没有组件 ID 参数，shim 不猜测 `(id, component)` 重载。前后镜头切换重建原生节点并使旧拍摄失效，必须再次等待 ready；后台 stop/error/同层 rendererror 会使 ref 失效，需条件卸载并重新挂载。

拍照显式要求 `skipProcessing: true`，返回原始临时图片、getImageInfo 尺寸及实际 jpg/png format；不承诺 Expo 的旋转、预览裁剪、JPEG 格式、精确压缩或 EXIF。`mirror` 映射 selfieMirror；微信默认 true，而 Expo 默认 false，shim 显式传值。非等价的 base64、PictureRef、onPictureSaved、处理/压缩选项报错。闪光支持 off/on/auto，enableTorch 映射 torch。

录像必须使用 `mode="video"` 和显式 `maxDuration: 1..300` 秒，不把微信默认 30 秒冒充无限录像。startRecord success 只表示开始，Promise 等到 stopRecord 或 timeoutCallback 提供有效文件才完成。timeoutCallback 同时用于异常退出，有文件仅证明产生了媒体文件，不能推断正常录制结束。开始/停止失败保留错误；停止失败后不能宣称设备已停止，ref 失效，原生最多仍可能录制到声明的上限。卸载/切换/原生中断拒绝待处理拍摄，迟到回调不能重新完成它。暂停预览/录像、mute、大小/码率/codec、镜头/尺寸枚举、非零 zoom、扫码/文档扫描均不具备等价实现，明确报错或报告 false 的能力标志。

camera 使用同层渲染时可以与普通节点叠加，但内部仍是原生渲染；同层失败或旧运行环境中普通 z-index 无法覆盖原生层，CSS 动画、fixed、父 overflow 裁剪也不可靠。当前不支持 CameraView children，覆盖内容请放在外部兄弟节点；叠层与后台恢复必须真机验证。Web CameraView 抛出 ERR_CAMERA_UNAVAILABLE，错误边界可降级；低层 camera 宿主仅显示不可用提示，不打开浏览器摄像头。

### 版本与待验证项目

选择器 chooseMedia 要求 2.10.0+，20 项选择要求 2.25.0+；系统权限查询 getAppAuthorizeSetting 要求 2.20.1+。camera/context 起于 1.6.0、initdone 起于 2.7.0、torch 起于 2.8.0；该 CameraView 子集整体要求 2.22.0+，以明确控制镜像及最长 300 秒录制。公开 RN/wx 导出未变化；shim 保持 Expo SDK 58 root 的 Camera/CameraView/hooks/PictureRef/PermissionStatus 导入面，使用上游 Expo 类型而非新增 RN 公共组件声明。

| 验证项 | 状态 |
| --- | --- |
| 真实权限弹窗、系统拒绝、微信隐私准入 | 未验证 |
| iOS/Android 真实预览、页面上下文绑定、镜像与照片方向 | 未验证 |
| 真机录制时长、切页/后台中断、停止失败后的设备状态 | 未验证 |
| 真机同层渲染、叠层、裁剪与镜头切换 | 未验证 |

2026-12-03 验收：Node v26.14.0 下 `npm test` 455/455、`npm run typecheck`、`npm run test:types` 通过；单测/编译 VM 覆盖实际权限矩阵、原图元数据、录像开始与完成的区别、提前停止/卸载/迟到回调、页面与 segment 归属、按包关闭和 alias 优先。PawDays 提取样本将非等价相册读权限查询置于独立错误边界，降级后仍能导航；不代表完整原应用无需修改。重建后的真实浏览器逐项点击八项媒体/权限操作均明确拒绝，自动权限 hook 进入错误边界，注入 wx 调用数为 0，普通计数按钮仍可用，无全局浏览器异常。未使用本机真实摄像头、麦克风或相册，上表真机项目仍未验证。

依据：[Expo SDK 58 Camera root](https://github.com/expo/expo/blob/sdk-58/packages/expo-camera/src/index.ts)、[Expo CameraView](https://github.com/expo/expo/blob/sdk-58/packages/expo-camera/src/CameraView.tsx)、[Expo ImagePicker](https://docs.expo.dev/versions/latest/sdk/imagepicker/)、[chooseMedia](https://developers.weixin.qq.com/miniprogram/dev/api/media/video/wx.chooseMedia.html)、[camera](https://developers.weixin.qq.com/miniprogram/dev/component/camera.html)、[createCameraContext](https://developers.weixin.qq.com/miniprogram/dev/api/media/camera/wx.createCameraContext.html)、[takePhoto](https://developers.weixin.qq.com/miniprogram/dev/api/media/camera/CameraContext.takePhoto.md)、[startRecord](https://developers.weixin.qq.com/miniprogram/dev/api/media/camera/CameraContext.startRecord.md)、[stopRecord](https://developers.weixin.qq.com/miniprogram/dev/api/media/camera/CameraContext.stopRecord.md)、[微信 APP 权限](https://developers.weixin.qq.com/miniprogram/dev/api/base/system/wx.getAppAuthorizeSetting.md)、[原生组件限制](https://developers.weixin.qq.com/miniprogram/dev/component/native-component.md)。

## 前台定位与权限

```js
// weapp.config.mjs：用途说明应替换为应用的真实用途。
export default {
  pages: { 'pages/index/index': './App.tsx' },
  requiredPrivateInfos: ['getLocation', 'startLocationUpdate', 'onLocationChange'],
  permission: { 'scope.userLocation': { desc: '用于显示附近门店' } },
};
```

只使用单次定位时，仅声明 `getLocation`。用途说明最多 30 个字符；构建器校验并透传声明，不会因导入 shim 自动增加权限或从 Expo 配置插件推断声明。微信后台还须完成适用类目、接口准入和隐私保护指引中的定位收集声明，并通过应用实际隐私授权流程取得同意；`scope.userLocation` 与隐私授权是两套检查，JSON 声明、`needAuthorization: false` 或模拟器成功均不能证明用户已经同意。用途配置要求微信客户端 7.0.0+，不是基础库 7.0.0。

```ts
import * as Location from 'expo-location';

const permission = await Location.requestForegroundPermissionsAsync();
if (permission.granted) {
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
}
```

`getForegroundPermissionsAsync` 每次读 `wx.getSetting`：缺少 `scope.userLocation` 为 undetermined，true 为 granted，false 为 denied。denied 的 `canAskAgain` 为 false，应由用户在微信设置中修改授权，不反复调用 authorize。申请只在 undetermined 时调用 `wx.authorize`，成功后重新读取权限；原始 fail 和同步异常拒绝 Promise，不把隐私/配置/平台错误伪装成用户拒绝。`expires: 'never'` 是 Expo 响应格式，不代表授权不可撤回；不会捏造 Android fine/coarse 或 iOS accuracy/scope 字段。微信 scope 授权也不证明操作系统允许微信定位或系统定位开关已开启。

`useForegroundPermissions` 返回 `[permission, request, get]`，初值为 null；默认挂载时读取状态，只有 `{ request: true }` 或显式调用 request 才申请。`{ get: false }` 可关闭自动读取。自动读取失败在渲染时抛出，由应用的 React 错误边界显示降级内容，不填充假权限；已捕获错误保留 console.error 日志，不再被宿主重复抛为全局异常，未捕获错误仍会传播。Web 可用 `{ get: false }` 禁止自动查询，并显式处理 request/get 返回的拒绝；显式调用返回的 Promise 由应用处理。`hasServicesEnabledAsync` 读取 `wx.getSystemSetting().locationEnabled` 的真实系统开关，缺失方法/字段时拒绝，不推测为 true。

单次定位明确传 `type: 'wgs84'`。`Accuracy.High` 及以上请求 `isHighAccuracy: true`，其余为普通精度；微信只有高精度开关，不能保证 Expo 六档的精度半径或导航传感器语义。纬经度按原值保留且校验范围，速度单位仍为 m/s，无效/负值为 null；优先使用微信 horizontalAccuracy，缺失时使用 accuracy，单位为米，统计置信度不保证与 Expo 一致。微信未说明高度参考基准，也无行进航向，故 altitude、altitudeAccuracy、heading 均为 null，尤其不把 Android 的 verticalAccuracy=0 当成完美精度。timestamp 是 shim 收到结果的 Unix 毫秒时间，不是未提供的 GPS 采样时间；不提供 mocked 或缓存假装 last-known fix。

### 持续定位的明确差距

2026-12-03 的微信文档有冲突：startLocationUpdate 支持请求 WGS84，但 onLocationChange 的字段说明固定为 GCJ02。shim 不直接转发该事件的坐标；事件仅作为更新信号，再调用 `wx.getLocation({ type: 'wgs84' })` 获取一份明确请求的 GPS 坐标。多个 shim 订阅共享一次读取，精度取订阅者最高请求，读取未完成时合并后续信号，不排队补发旧位置。它不是 Expo 原生定位管理器的等价替换，会增加 getLocation 调用并受微信频率限制；失败送入 watchPositionAsync 的第三个 errorHandler（字符串），未传时输出明确警告，不继续交付旧坐标或授权成功。时间/距离原生间隔及 Android 设置弹窗无等价映射，显式请求这些能力会报错，不能用 JS 滤波冒充省电语义。

```ts
const subscription = await Location.watchPositionAsync({}, onPosition, onLocationError);
// 页面离开时必须移除订阅。
subscription.remove();
```

**持续定位生命周期必须由此 shim 独占管理**：不要同时使用其他库或直接调用 wx.startLocationUpdate/Background/stopLocationUpdate。shim 内并发订阅只启动一次，移除一个订阅立即阻断其回调，最后一个订阅移除才异步停止，并用原回调引用解绑，不调用无参数 offLocationChange。停止/重启串行化，启动失败解绑并允许重试，迟到读取不交付给已移除订阅。但微信 stopLocationUpdate 是全局操作，没有会话令牌，也会停止后台定位；仅统计 shim 订阅无法探测别的库的所有权。停止失败由 errorHandler/警告报告，底层仍可能运行，不能宣称位置采集已停止。应用须在离页/卸载时主动清理订阅；shim 不将前台定位改成后台任务。

后台权限/TaskManager 更新任务/地理围栏、最后已知位置、地理编码与反向解析、校准航向、provider 详情和 Android 网络设置弹窗调用均拒绝带 `ERR_LOCATION_UNAVAILABLE` 的错误。`isBackgroundLocationAvailableAsync` 为 false。Web 不访问浏览器 geolocation，也不调用注入的 wx；所有定位/权限操作拒绝，能力查询如后台可用性仍为 false。

### 版本与验证边界

- getSetting/authorize：基础库 1.2.0；getLocation 当前文档未标原始 API 引入版本，插件 1.9.6 不应当成普通 API 最低版本。
- 高精度选项：2.9.0；getLocation 从 2.17.0 起受调用频率限制。
- start/stopLocationUpdate：2.8.0；on/offLocationChange：2.8.1；on/offLocationChangeError：2.19.5。本 shim 持续监听要求这些方法均存在，不能在缺失错误监听时假装完整订阅。
- getSystemSetting：2.20.1；微信隐私辅助 API：2.32.3，隐私流程由应用完成，不由 shim 绕过。
- Node fake wx 和编译 VM 只能验证请求、结果、拒绝路径及订阅清理。真实权限弹窗、坐标系、定位精度/耗电、频率限制、前后台生命周期与停止行为均 **未验证**。开发者工具文档说明只模拟 GCJ02，不能用其定位结果证明真机 WGS84 一致性；本次未读取本机真实位置。

2026-12-03 验收：Node v26.14.0 下 `npm test` 421/421、`npm run typecheck`、`npm run test:types` 通过。单测覆盖真实权限状态、失败传递、WGS84 参数与结果、并发订阅、启动/停止失败、迟到回调和卸载；编译 VM 与 Web 集成覆盖声明透传、alias/禁用及权限 hook 错误边界。真实浏览器逐项点击八个定位/权限/不支持能力操作，均明确拒绝，注入 wx 调用数为 0；自动权限 hook 的错误边界显示降级内容，保留一条预期错误日志，其余按钮仍可使用，无全局未捕获异常。未读取真实位置，真机验证仍按上表标为未验证。

依据：[Expo SDK 58 root 类型](https://github.com/expo/expo/blob/sdk-58/packages/expo-location/src/Location.types.ts)、[Expo Location](https://docs.expo.dev/versions/latest/sdk/location/)、[wx.getLocation](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.getLocation.md)、[startLocationUpdate](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.startLocationUpdate.md)、[onLocationChange](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.onLocationChange.md)、[stopLocationUpdate](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.stopLocationUpdate.html)、[getSetting](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/setting/wx.getSetting.md)、[authorize](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/authorize/wx.authorize.md)、[系统定位开关](https://developers.weixin.qq.com/miniprogram/dev/api/base/system/wx.getSystemSetting.md)、[app.json](https://developers.weixin.qq.com/miniprogram/dev/reference/configuration/app.md)、[隐私授权](https://developers.weixin.qq.com/miniprogram/dev/framework/user-privacy/PrivacyAuthorize.md)。
