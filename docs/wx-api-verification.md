# wx API verification results

Existing simulator probes were verified in WeChat DevTools (devtools 2.02.2609250,
base library 3.18.1, iOS iPhone 12/13 simulator) using the hand-written probe project
`.probe-wx/` (gitignored). Method: `automation_evaluate` executing probe functions in
the real runtime, results read back via `wx.getStorageSync`.
**Not verified on real devices or Android.**

## WeappButton

### 使用指南（P2-1）

从 `react-native-weapp/wx` 导入微信专用能力；普通 RN `Button` 不承担原生授权。
`WeappButton` 支持 `children` / `title`、RN `style`、`testID`、`nativeID`、
`pointerEvents`、`onLayout`、`onPress`，以及 `disabled`、`hoverClass` 和下表的微信属性。
原生能力须由用户点击触发；`onPress` 只是点击通知，不代表授权成功。
七个原生事件回调均以 RN 风格的 `event.nativeEvent` 包装微信原始 `detail`，不伪造成功结果。

```jsx
import React from 'react';
import { Text, View } from 'react-native';
import { WeappButton, login } from 'react-native-weapp/wx';

export function AccountActions({ submitLoginCode, submitPhoneCode, reportFailure }) {
  return (
    <View>
      <WeappButton
        title="登录"
        onPress={() => { login().then(submitLoginCode).catch(reportFailure); }}
      />
      <WeappButton
        openType="getPhoneNumber"
        onGetPhoneNumber={({ nativeEvent }) => {
          if (nativeEvent.code) {
            submitPhoneCode(nativeEvent.code).catch(reportFailure);
          } else {
            reportFailure(nativeEvent);
          }
        }}
      >
        <Text>授权手机号</Text>
      </WeappButton>
    </View>
  );
}
```

`submitLoginCode` / `submitPhoneCode` 是业务方提供的异步处理函数，将各自凭据发送给自己的服务端；
`reportFailure` 展示失败或拒绝。本示例不实现网络请求、服务端换取或解密，也不记录凭据。

- `login(options?: { timeout?: number }): Promise<string>`：包装 `wx.login`，只返回非空登录
  `code`；即使原生调用成功，缺少 `code` 也会拒绝。原生失败对象原样作为拒绝原因保留。
  `timeout` 单位为毫秒，基础库 **1.9.90** 起支持；包装器不设置默认值，官方文档也未列默认值或 API 引入版本。
- `checkSession(): Promise<void>`：包装 `wx.checkSession`，成功无返回值、原生失败原样拒绝；
  无 `timeout` 参数，官方文档未列 API 引入版本。它检查最近一次获取登录 `code` 对应的
  `session_key` 是否有效，**不是**检查应用服务端登录状态，也不会自动登录。
- 无可用 `wx` / 原生方法时拒绝。在 **Web 构建**中，两项 API 即使注入 fake `wx` 也拒绝；
  `WeappButton` 保留普通 `onPress`（受 `disabled` 等交互属性约束），以 CSS 显示原生能力不可用提示，
  并提供 `title` / `aria-description`，绝不派发七个原生授权/能力事件或模拟授权。

### 按钮属性与事件版本

以下为[官方 button 文档](https://developers.weixin.qq.com/miniprogram/dev/component/button.html)
列出的基础库最低版本，不等同于本项目的真机验证或账号权限保证。

| React 属性 | WXML 属性 | 基础库 |
| --- | --- | --- |
| `openType` | `open-type` | 1.1.0（具体值另见下表） |
| `lang` | `lang` | 1.3.0 |
| `sessionFrom` | `session-from` | 1.4.0 |
| `sendMessageTitle` | `send-message-title` | 1.5.0 |
| `sendMessagePath` | `send-message-path` | 1.5.0 |
| `sendMessageImg` | `send-message-img` | 1.5.0 |
| `showMessageCard` | `show-message-card` | 1.5.0 |
| `appParameter` | `app-parameter` | 1.9.5 |

| `openType` | 值的基础库版本 | React 回调 → 原生事件 | 事件基础库版本 |
| --- | --- | --- | --- |
| `contact` | 1.1.0 | `onContact` → `contact` | 1.5.0 |
| `getPhoneNumber` | 1.2.0 | `onGetPhoneNumber` → `getphonenumber` | 1.2.0 |
| `getUserInfo` | 1.3.0 | `onGetUserInfo` → `getuserinfo` | 1.3.0 |
| `chooseAvatar` | 2.21.2 | `onChooseAvatar` → `chooseavatar` | 2.21.2 |
| `launchApp` | 1.9.5 | `onLaunchApp` → `launchapp` | 2.4.4 |
| `openSetting` | 2.0.7 | `onOpenSetting` → `opensetting` | 2.0.7 |
| `share` | 1.2.0 | 无本子路径提供的结果事件 | — |
| `feedback` | 2.1.0 | 无本子路径提供的结果事件 | — |
| `launchApp`（错误） | 1.9.5 | `onError` → `error` | 1.9.5 |

`error` 在官方文档中仅适用于 `launchApp`，不是所有授权失败的统一入口；
应在各能力回调的 `nativeEvent` 中判断结果。`share` 提供按钮入口，页面内容由显式配置开启的 `useShareMessage` / `useShareTimeline` 提供，见[分享与业务能力指南](weapp-native-capabilities.md)；普通 tap 不代表分享成功。

另外支持官方[隐私授权文档](https://developers.weixin.qq.com/miniprogram/dev/framework/user-privacy/PrivacyAuthorize.md)
明确列出的独立 `agreePrivacyAuthorization`、实时手机号 `getRealtimePhoneNumber`（2.21.2 起）、以及 `getPhoneNumber|agreePrivacyAuthorization`、`getRealtimePhoneNumber|agreePrivacyAuthorization` 和 `getUserInfo|agreePrivacyAuthorization` 组合（2.32.3 起），并提供 `phoneNumberNoQuotaToast`、`onGetRealtimePhoneNumber` 与 `onAgreePrivacyAuthorization` 回调。
不支持任意 `openType` 拼接；组合也不免除小程序隐私声明、账号资格和用户同意要求。

### 凭据与服务端边界

- [登录 code](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html)
  有效期 **5 分钟、单次使用**，只能由自己的服务端调用
  [code2Session](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.md)
  换取 `openid` / `session_key`；AppSecret 与 `session_key` 不得放进客户端或返回给客户端。
  [checkSession 官方说明](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.checkSession.html)
  不替代服务端会话校验。
- [新版手机号](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/getPhoneNumber.md)
  从 **2.21.2** 起在 `nativeEvent.code` 返回手机号凭据，有效期 **5 分钟、单次使用**，无需先调用
  `login()`。它与登录 `code` **不是同一种凭据**，必须走服务端手机号换取接口，不能传给 code2Session。
- [历史手机号接口](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/deprecatedGetPhoneNumber.md)
  的 `encryptedData` / `iv` 需要服务端持有的匹配 `session_key` 解密。
  **不要在手机号回调里调用 `login()`**：刷新密钥可能使旧数据无法解密。本库不实现换取、解密或密钥管理。
- [头像与用户资料](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/userProfile.md)：
  `onChooseAvatar` 的 `nativeEvent.avatarUrl` 是临时路径；从 **2.24.4** 起内容安全检查不通过时不触发回调。
  `getUserInfo` 虽仍列在按钮能力中，不能可靠获取真实昵称/头像；匿名资料不能当作真实资料授权成功。

### 验证边界：UNVERIFIED

上述版本与行为来自官方文档；真实账号权限、用户同意/拒绝、隐私组合、手机号换取、头像安全检查，
以及 iOS / Android 真机上的原生授权流程均 **UNVERIFIED（未验证）**。
本项未调用真实登录/授权 API，未上传或发布；fake `wx` 单测不计为原生授权验证。
本地真实浏览器已验证普通点击、禁用/恢复和 `openType` 切换；模拟七个 DOM 能力事件不触发原生回调，
注入 `wx` SDK 后登录与会话检查仍拒绝且调用次数为零，可见提示与辅助说明正常。
本文既有模拟器 CSS、数组 `setData` 等探测数据与 P2-1 授权能力无关，不能作为授权成功的证据；
fake `wx` 或合成事件测试也不能替代真实账号与真机验证。
2026-12-03 本地 `npm test` 372 项、`npm run typecheck`、`npm run test:types` 和三个示例构建通过；
包含仓库外 CLI 构建、编译后 VM Page 与 Web 集成用例。`npm pack --dry-run --json` 清单包含 `dist/wx.js` 与 `types/wx.d.ts`，未实际发布。

## Array `setData` paths (2026-12-03)

A disposable native Page on the same DevTools/base-library versions ran each
`this.setData` inside the previous call's native callback, cloning `this.data`
after completion and storing the results with `wx.setStorageSync`. This is a
Page-local probe, not the automator's `getCurrentPages().setData` proxy.

- Initial `probe`: `[{id:'a'}, {id:'b'}, {id:'c'}]`.
- `{'probe[1]': {id:'inserted'}, 'probe[3]': {id:'d'}}` produced
  `[a, inserted, c, d]`: indexed updates preserve untouched items and grow arrays.
- `{'probe.length': 2}` produced the **object** `{length: 2}`, not a shortened
  array. It must not be used to remove trailing children.
- `{probe: [{id:'a'}]}` correctly replaced and shortened the array.
- An earlier automator-proxy probe returned null-filled entries; that tooling
  result was rejected and is not evidence of native `setData` behavior.
- Runtime optimization therefore uses complete changed/new items at affected
  indices for growth/reorder, and whole-array replacement for every shrink.
  Native array order, rendering and performance on iOS/Android devices remain
  **unverified**. The local test used an approved test AppID only in disposable
  output, with no upload or publication.

## Host CSS defaults

- A bare `<text>` computes to `font-size: 16px` and `font-family: Times`; a bare
  `<view>` computes to `box-sizing: content-box`. Both differ from React Native
  (14px system font, border-box).
- The generated `app.wxss` therefore sets a 14px system font stack on `page`,
  `box-sizing: border-box` on every host element, and font inheritance on
  `input`/`textarea`/`button`. After this, `#outer-press` computes to
  `border-box` and `#status-deep` to `14px`.
- `pointerEvents="box-none"` is emitted as `pointer-events: none` on the
  container plus a generated class that sets `pointer-events: auto` on host
  descendants. In DevTools the container computes to `none` while its child
  computes to `auto`. `pointerEvents="none"` blocks the whole subtree;
  `box-only` is the inverse.

## File system (`wx.getFileSystemManager`)

- `wx.env.USER_DATA_PATH` is `http://usr` in DevTools (differs on real devices; always
  read it from `wx.env`, never hardcode).
- All expected sync/async methods exist: `mkdir/writeFile/readFile/readdir/stat/unlink/
  rmdir/access/copyFile/rename/saveFile/appendFile/readCompressedFile` (+`Sync` variants).
- utf8 text roundtrip: works. base64 write/read roundtrip (`writeFileSync(f, b64, 'base64')`
  / `readFileSync(f, 'base64')`): works.
- Binary write/read roundtrip (ArrayBuffer, no encoding): **works**, but the returned
  buffer fails `instanceof ArrayBuffer` — it is created in a different JS realm
  (`constructor.name === 'ArrayBuffer'`, `byteLength` correct, `new Uint8Array(buf)` works).
  **Never use `instanceof ArrayBuffer` in mini program code**; use `byteLength`/`constructor.name`
  or `ArrayBuffer.isView` checks instead.

## Fonts (`wx.loadFontFace`)

- Package-relative sources (`url("/assets/x.ttf")`, relative paths): **fail** with
  `loadFontFace:fail createDownloadTask:fail invalid url`. Fonts inside the mini program
  package cannot be referenced by path.
- **data URIs work** (`url("data:font/ttf;base64,...")` — also `application/x-font-ttf` and
  `font/truetype` mime variants), with `global: true` and no `scopes`. This is the only
  working offline approach: font bytes must be inlined into the JS bundle as base64.
  Verified the font actually applies: canvas `measureText` width with the loaded family
  differs from the fallback (106.24 vs 103.0 for the same string at 20px).
- Files written to `wx.env.USER_DATA_PATH` also load (`url("http://usr/probe-font.ttf")` ok),
  but package asset bytes are not readable at runtime, so this is only useful for
  downloaded fonts.

## Device / window info

- `wx.getWindowInfo()`: `safeArea` is a **rect** (`{top,left,right,bottom,width,height}` —
  bottom/right are coordinates, not insets). Insets: `bottom inset = screenHeight - safeArea.bottom`
  (e.g. 844-810=34), `top inset = safeArea.top` (47), plus `statusBarHeight`, `screenTop`, `pixelRatio`.
- `wx.getDeviceInfo()`: in the simulator `platform` is **`devtools`**, `brand: "devtools"`.
- `wx.getAppBaseInfo()`: `{ SDKVersion, language, version, host: { env: "WeChat" }, ... }`.

## Vibration

- `wx.vibrateShort` succeeds for `heavy`/`medium`/`light` **and invalid types** in the
  simulator — no parameter validation there. `wx.vibrateLong` ok.

## Media picker (`wx.chooseMedia`)

- API exists (`wx.canIUse` true), but in the simulator calls never invoke success/fail
  callbacks (observed `timeout-no-callback` even for invalid `mediaType`/`sourceType`/`count: 0`).
  Field semantics **unverified** — currently implemented per official docs. `wx.chooseImage`
  also exists as a fallback.

## Date and time picker (`picker`)

- The generated `examples/Verify.tsx` page rendered the date picker and its
  initial value. DevTools automator dispatched `change` with `2026-01-23` and
  `cancel` on the WXML picker. The page displayed the new date and reported both
  callbacks. Native wheel selection and cancellation by touch remain unverified.
- The time-mode event mapping and browser date/time inputs were exercised in
  automated renderer tests. [WeChat picker reference](https://developers.weixin.qq.com/miniprogram/dev/component/picker.html)
- The compiled Showcase's appointment demo kept the selected date and time
  together after DevTools dispatched both change events. A subsequent date
  cancellation changed the event message and preserved the appointment.

## Asset downloads (`wx.downloadFile`)

- A compiled page using `useAssets` displayed the domain-list failure returned by
  DevTools with domain checking enabled. With `setting.urlCheck` disabled in a
  disposable local project's private config, it downloaded an HTTPS URL and
  verified that the returned `http://tmp` file was readable with `accessSync`.
  Production requests depend on the Mini Program's configured download domains.
  [WeChat downloadFile reference](https://developers.weixin.qq.com/miniprogram/dev/api/network/download/wx.downloadFile.html)
- In the Showcase, a mocked download returning the bundled image reached the
  image load callback. A mocked HTTP 404 displayed the download error. The
  downloaded path and image result are displayed separately.

## Offscreen canvas (`wx.createOffscreenCanvas({ type: '2d', width, height })`)

- Has `width`/`height` props, `getContext('2d')` (with `ctx.canvas` back-ref),
  `toDataURL()` (produces `data:image/png;base64,...`), `createImage`,
  `requestAnimationFrame`/`cancelAnimationFrame`. **No `convertToBlob`.**

## Scroll-driven animation

- The showcase's collapsible header was mounted in DevTools. Scrolling its
  `ScrollView` to 160 px translated the header by −40 px. Scrolling back to
  150 px immediately changed the translation to −30 px. The compiled browser
  showcase checks the same transition. [React Native Animated](https://reactnative.dev/docs/animated#diffclamp)

## Application state

- A compiled page with no `AppState` subscription read `active`, `background`,
  and `active` from `currentState` while DevTools invoked the generated app's
  `onHide` and `onShow` methods. Physical background and foreground transitions
  still need device testing. The compiled browser showcase verifies change events
  with `visibilitychange`. [WeChat App lifecycle](https://developers.weixin.qq.com/miniprogram/dev/reference/api/App.html)

## Navigation

- `getCurrentPages()[].route` has **no leading slash** (e.g. `pages/probe/index`);
  `.options` is the query object.
- **Query values in `options` are NOT percent-decoded**: opening
  `/pages/x/index?x=hello%20world&sym=%2B` yields `options.x === "hello%20world"`.
  Routers must `decodeURIComponent` values themselves; failing to do so double-encodes
  when values are re-used.
- Page stack cap: `navigateTo` fails with `navigateTo:fail webview count limit exceed`
  once the stack reaches **10 pages**. `redirectTo` at the cap is the correct fallback.
- `navigateBack({ delta })` with an oversized delta silently unwinds to the first page;
  at the root it fails with `navigateBack:fail cannot navigate back at first page.`.
- `navigateTo` to a **tabBar page fails** (`can not navigateTo a tabbar page`);
  `switchTab` to a non-tabBar page fails (`can not switch to no-tabBar page`).
- **`switchTab` drops the query string entirely** (target page `options` is `{}`) —
  passing params to tab pages needs a side channel (e.g. a module-level stash).
- **`reLaunch` preserves the query even for tabBar pages** (`options.y === "2"` observed)
  and resets the stack to length 1 — an alternative when params must reach a tab page.
- `redirectTo` replaces the top page, keeping stack length.
- `wx.setNavigationBarTitle` called in `onLoad` applies correctly (visually verified).
- A cold launch of the generated `examples/Verify.tsx` page with
  `label=hello%20world&symbol=%2B%26%3D&percent=%2520` exposed those same encoded
  values through `wx.getLaunchOptionsSync().query`. The compiled Expo Linking hook
  rendered the `weapp:///pages/index/index` URL with its query intact and parsed
  `label` as `hello world`. Foreground entry and subscription cleanup were tested
  with mocked `wx.onAppShow` and `wx.getEnterOptionsSync` in a compiled bundle.
- Starting the Showcase at `pages/case/_id_` with
  `id=route&label=hello%20world` displayed the encoded React Native launch
  path and the decoded Expo Linking entry label `hello world`.

## app.json tabBar

- Compiles and renders without `iconPath`/`selectedIconPath` (icons are optional).
  Icon byte/size constraints unverified.

## Layout architecture findings (PawDays real-app verification)

Verified with the real PawDays app (12 routes) in the same simulator:

- **The page root must be viewport-constrained.** `page { height: 100% }` alone is not
  enough: the RN root view's `flex: 1` is meaningless because `<page>` is not a flex
  container, so the root grows with content, the page scrolls instead of inner
  scroll-views, and `position: absolute; bottom: N` elements (floating tab bars) anchor
  to the bottom of the *document* instead of the viewport. Fix: pages wrap their tree in
  `<view class="rnw-root">` with `height: 100%; display: flex; flex-direction: column;
  position: relative; overflow: hidden`. After the fix the page no longer scrolls
  (verified: `pageScrollTo` is a no-op), scroll-views scroll internally, and the floating
  tab bar stays fixed at the viewport bottom.
- **Segment components must NOT use that wrapper.** `virtualHost` segment hosts have no
  box; a `height: 100%; overflow: hidden` wrapper inside segments collapses or clips all
  deep content (observed: card backgrounds rendered, all inner content invisible).
  Pages and segment components therefore use different WXML wrappers.
- Real tap on a card navigated correctly: `pages/index/index` → `pages/widget/_id_`
  with `options.id === "photo_frame"` (dynamic route param passed encoded; decoded
  by the router runtime).
- Template cards, lucide SVG icons (rendered as data-URI background images), the custom
  animated tab bar, font rendering, and windowed FlatList rows all render correctly in
  the real simulator.
- Console showed only one app-level warning (`ThemeChange` listener count), no JS errors.

- **webp images render correctly** in `<image>` components, including alpha channels
  (verified with the PawDays hero cat PNG converted to webp: renders with transparency intact).
  JPEG/PNG recompression and webp conversion are available via the `optimizeImages` build option.

- **bindlongpress suppresses tap.** With `bindlongpress` present on an element, any press
  held longer than ~350-500ms fires `longpress` and the `tap` event is never delivered —
  even when nothing handles the long press. Because the templates bind events uniformly,
  this made every slow press dead across the whole app. Fix: long presses are detected in
  JS (touchstart + 500ms timer), the template no longer binds `longpress` natively, and a
  tap is only suppressed when a long press actually fired on that node. Verified in the
  simulator: a 1s hold on a filter chip now still applies the filter.
- **automation x/y taps are unreliable** in this DevTools version: coordinate taps on
  `.rnw-root` produced no events at all, while selector taps (by id or
  `tag[data-node-id="N"]`) synthesize correct touches. Attribute selectors work for the
  automation tap action but not inside `wx.createSelectorQuery`.
- **Rebuilt output is not hot-reloaded reliably**: after overwriting the dist files the
  simulator kept running the previous build until the project was closed and reopened.
