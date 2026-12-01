# Expo SDK 适配

`requireNativeModule` 在 native 路径调用 `requireOptionalNativeModule`。后者先执行 `ensureNativeModulesAreInstalled`，查 `globalThis.expo.modules`，接着尝试 `NativeModulesProxy` 与 TurboModule 代理。`requireNativeViewManager` 对应 Expo native view 入口，通过 RN 宿主组件及视图配置加载，不属于纯 JS 模块表。Expo 的 `NativeModule`/EventEmitter 提供订阅和生命周期契约，需要将微信 on/off 注册与解除配对。 [Module lookup](https://github.com/expo/expo/blob/sdk-58/packages/expo-modules-core/src/requireNativeModule.ts) · [View manager](https://github.com/expo/expo/blob/sdk-58/packages/expo-modules-core/src/NativeViewManagerAdapter.tsx)

SDK 58.2.0 的 `registerWebModule` 调用安装函数后向 `globalThis.expo.modules[moduleName]` 写入单例。被查阅的 `requireNativeModule.web.ts` 仅在 `globalThis.ExpoDomWebView` 存在时由 optional native lookup 读取该表，无 window 的缺省路径返回空对象。一些 SDK Web 入口直接导出普通对象或浏览器实现，例如 `ExpoLocation.web.ts`。因此统一 registry 适合内部 Adapter 契约，透明替换现有包仍需按入口逐个验证。实验 05 通过 Webpack exact alias 选择入口，Node 测试证实了回调、错误和数据映射。 [模块源码](https://github.com/expo/expo/tree/sdk-58/packages/expo-modules-core/src) · [Location Web 源码](https://github.com/expo/expo/blob/sdk-58/packages/expo-location/src/ExpoLocation.web.ts)

| Expo SDK | 微信候选 | 状态 | 边界 |
|---|---|---|---|
| expo-location | getLocation、位置更新 | Partial | 前台坐标已测试契约。WGS84、精度、后台生命周期、隐私与权限分开验证 |
| expo-image-picker | chooseMedia | Shim Required | 交互与权限、临时路径、数量及取消语义 |
| expo-camera | camera 组件 | Rewrite Required | 页面组件权限、相机实例、barcode 配置与 UI 生命周期 |
| expo-file-system | FileSystemManager | Rewrite Required | 用户根目录、文件生命周期、下载任务与访问权限 |
| expo-clipboard | Clipboard API | Partial | setStringAsync 已测试契约，读取、监听和多格式需验证 |
| expo-haptics | vibrateShort / Long | Shim Required | 样式映射为较少的振动级别，硬件差异 |
| expo-device | getDeviceInfo/getWindowInfo | Partial | 基础信息有映射，设备分类与系统字段不同 |
| expo-network | getNetworkType/onNetworkStatusChange | Shim Required | 联网、可达性与网络类型语义不同 |
| expo-audio | InnerAudioContext / RecorderManager | Rewrite Required | 音频会话、后台、录音授权、资源释放 |
| expo-video | video + VideoContext | Rewrite Required | UI、seek 事件与后台播放 |
| expo-font | loadFontFace | Shim Required | 字体格式、域名、字号与作用域 |
| expo-asset | 小程序包内、分包或 CDN | Rewrite Required | RN 数字 ID、下载缓存和 URI 生命周期 |
| expo-image | image | Rewrite Required | placeholder、磁盘缓存策略、priority、transition |
| expo-secure-store | 无等价通用持久接口 | Unsupported | 微信 Storage 无 Expo Keychain/Keystore 安全与生物认证语义 |
| expo-notifications | requestSubscribeMessage | Unsupported | 面向模板的订阅与 native 本地/远程通知契约不同 |
| expo-splash-screen | launch 与页面生命周期 | Unsupported | App 控制的屏幕 UI 生命周期不同 |
| expo-constants | getAccountInfoSync + build config | Shim Required | 公开配置、AppID 与运行环境，Expo ownership/eas 配置逐字段定义 |

[Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/) · [Taro 小程序 API](https://docs.taro.zone/docs/apis/)

## 微信专有 API

共享入口可用目标文件封装能力。微信侧 `Platform.OS = 'weapp'`，`Platform.select` 优先命中 `weapp` 键后回退 `default`。实际 RN 的 Platform 静态类型是 discriminated union，直接尝试 module augmentation 可能与内置类型冲突。PoC 在跨平台 TSX 用 `String(Platform.OS)` 作窄范围判断。正式包可导出自己的平台类型或提供小程序专用 tsconfig `paths` 与类型声明，测试库的 `ios ? … : android` 默认分支及 `web` 探测。

| API | 调用前提 | 验证 |
|---|---|---|
| getWindowInfo | 支持该 API 的基础库 | DevTools 游客模拟器返回 390 |
| wx.login | 测试 AppID，服务端兑换一次性 code | 待测试 AppID，禁止把 code 写进日志 |
| wx.requestPayment | 已配置商户与后端签名，测试订单 | 待商户环境和操作者支付授权 |
| wx.getLocation | 隐私声明、能力权限和用户授权 | Mock 回调已测，真实授权待测 |
| wx.scanCode | 设备或有相机能力的测试环境 | 待真机 |
| wx.chooseMedia | 隐私声明和媒体选择授权 | 待真机 |
| wx.requestSubscribeMessage | 管理后台模板与用户主动点击 | 待测试 AppID 和模板 |

[微信 wx.login](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html) · [微信支付](https://developers.weixin.qq.com/miniprogram/dev/api/payment/wx.requestPayment.html) · [微信前台定位](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.getLocation.html) · [微信扫码](https://developers.weixin.qq.com/miniprogram/dev/api/device/scan/wx.scanCode.html) · [微信媒体选择](https://developers.weixin.qq.com/miniprogram/dev/api/media/video/wx.chooseMedia.html) · [微信订阅消息](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/subscribe-message/wx.requestSubscribeMessage.html)
