# 微信页面分享、订阅、支付与更新

这些接口从 `react-native-weapp/wx` 导入，不通过 Expo 的系统分享、推送或浏览器 shim 模拟。本文依据 2026-12-03 的微信官方契约；**真实分享、授权订阅、支付和版本更新未验证**，客户端成功回调也不等于服务端业务成功。

## 页面分享

配置显式开启分享回调，默认两项都关闭：

```js
export default {
  pages: { 'pages/index/index': './App.tsx' },
  share: { message: true, timeline: true },
};
```

同样适用于 `router: { appDir: './app' }`。朋友圈菜单要求页面同时允许“发送给朋友”，因此 `timeline: true` 必须同时设置 `message: true`；无效组合在写入产物前报错。开关作用于本次构建的所有页面；在 `Page()` 定义时生成对应 `onShareAppMessage` / `onShareTimeline`，不是在挂载后临时添加函数。不开启的回调不存在；开启但没有 hook 的页面返回默认分享描述 `{}`，内容由微信决定。

```tsx
import { useShareMessage, useShareTimeline, WeappButton } from 'react-native-weapp/wx';

function Screen({ item }) {
  useShareMessage(event => ({
    title: item.title,
    path: `/pages/index/index?id=${encodeURIComponent(item.id)}`,
  }));
  useShareTimeline({ title: item.title, query: `id=${encodeURIComponent(item.id)}` });
  return <WeappButton title="分享" openType="share" />;
}
```

hook 接受描述对象或返回描述对象的函数，使用最新渲染状态。消息回调获得原生 `from: 'button' | 'menu'`、可选 `target` / `webViewUrl`，不把它改造成 RN tap 事件；`path` 必须是以 `/` 开头的完整小程序页面路径。朋友圈只能设 `query`，不能跳到其他页面。

需要异步内容时返回 `{ title, path, promise: Promise<ShareMessageContent> }`，不能直接返回 Promise。微信在三秒内未 resolve 时使用同步默认描述；本库不伪造分享成功、延长时限或添加成功回调。消息 `promise` 需基础库 2.12.0+，朋友圈 `promise` 需 3.12.0+；朋友圈回调本身需 2.11.3+，Android/iOS 客户端需微信 8.0.24+。更低版本只使用平台支持的同步字段；包含 `web-view` 的页面不能发起朋友圈分享。

建议每页每种分享只注册一个 hook。多个 hook 按实际挂载顺序最后注册的生效；卸载只移除自己的注册，恢复仍存在的描述。页面卸载清空描述，多个页面不共享内容。未配置开启或不在活动 Page 内使用 hook 会报错；Web 中 hook 仅给出明确警告，不创建微信菜单、不转发卡片，也不调用 `window.open`。`WeappButton` 的普通 `onPress` 仍可用，但 tap 不是分享成功。

## 订阅消息

```ts
import { requestSubscribeMessage } from 'react-native-weapp/wx';

const result = await requestSubscribeMessage({ tmplIds: ['后台选择的模板 ID'] });
```

在真实用户点击中调用；基础库 2.8.2+ 的官方说明也允许支付回调，不能在 effect、启动或后台自动申请。包装不主动请求、不延期调度，也不把一次 consent 变成长期权限。

基础库 2.4.4+；当前官方上限为五个模板，2.4.4–2.8.3 仅一个。多模板还要求 iOS 微信 7.0.6+ / Android 7.0.7+，不能混合一次性和永久模板；平台按设备、模板类型及配置验证，原生失败原样拒绝 Promise。本库不猜测基础库对应的上限，也不拆成多次弹窗。

成功对象原样返回，**`errMsg: '...:ok'` 不表示全部同意**：

| 模板结果 | 解释 |
| --- | --- |
| `accept` | 接受订阅 |
| `reject` | 拒绝/关闭该订阅 |
| `ban` | 平台封禁该模板 |
| `filter` | 未成功订阅；官方不同段落分别解释为重复标题或内容不合规过滤，勿当成接受 |
| `acceptWithAudio` | 接受并带语音提醒 |
| `acceptWithAlert` | 长期订阅的强提醒；一次性强提醒仍可能为 `accept`，以原生附加信息为准 |

未知未来结果及原生附加字段也保留，不转换成布尔值。API 级 `20004`（全局开关关闭）、`20005`（小程序被封禁）不同于某个模板的 `reject` / `ban`；`10005` 可能表示后台等场景无法显示 UI，`20003` 表示数量过多。不要丢弃 `errCode` / `errMsg`。

用户 consent 之后仍须由自己的服务端保存允许使用的模板资格并调用消息发送接口；客户端不发送订阅通知、不生成服务端 access token，也不等价于 `expo-notifications`。

## 支付

`requestPayment({ timeStamp, nonceStr, package, signType?, paySign })` 只转交原生支付请求，Promise 由原生 success/fail 决定；取消和错误原样拒绝，没有默认签名算法、客户端签名、重试或“模拟支付成功”。

先在微信公众平台申请支付接入，再由自己的服务端创建订单、获取 `prepay_id`、签名并向客户端返回这些字段。v3 使用 RSA；MD5/HMAC-SHA256 仅适用于 v2，并须与下单协议一致。不要把商户密钥、私钥或 access token 放进 bundle、Expo extra、公开环境变量或日志。

**不能仅凭客户端 Promise resolve 发货或标记已支付**：服务端应验签支付通知或查询订单，并保证业务处理幂等。Web、Node 和缺少原生接口的环境报错，不弹支付 UI、不访问商户服务。

## 版本更新

`getUpdateManager()` 需基础库 1.9.90+。返回本库包装的全局管理器；同一原生实例只注册一次 check/ready/failed 监听，客户端自己检查及下载，本库不轮询、不自动应用更新。

```tsx
import { useEffect } from 'react';
import { Alert } from 'react-native';
import { getUpdateManager } from 'react-native-weapp/wx';

function UpdateNotice() {
  useEffect(() => {
    const manager = getUpdateManager();
    const subscription = manager.onUpdateReady(() => {
      Alert.alert('更新已就绪', '是否重启并使用新版本？', [
        { text: '稍后', style: 'cancel' },
        { text: '重启', onPress: () => manager.applyUpdate() },
      ]);
    });
    return () => subscription.remove();
  }, []);
  return null;
}
```

`onCheckForUpdate` 接收原生 `{ hasUpdate }`；ready/failed 不伪造载荷。每次注册返回独立 `{ remove() }`，可重复移除，页面或 effect 的清理由应用负责。官方没有 `offUpdateReady`、destroy、取消下载 API，因此 **remove 仅取消本地订阅，不注销原生监听或销毁全局管理器**。

只有下载就绪并由应用确认后才显式调用 `applyUpdate()`，它会重启小程序进入新版本；本库不会自动调用或把失败当成就绪。Web 和不支持的 SDK 无管理器，不假造版本、进度或可更新状态。

## 启动参数与场景

`getLaunchOptionsSync()` 需基础库 2.1.2+，返回原生启动对象（与 `App.onLaunch` 一致），包括 `path`、`query`、数值 `scene` 和原生其他字段，不复制、归一化或用 `1000` 替换未知场景。它不是当前每次 `onShow` 的实时参数；Android Home 键退出后从桌面再次进入可能保留旧场景。

`LaunchScene` 只提供已核实的便捷子集：`OTHER=1000`、`CHAT=1007`、`GROUP_CHAT=1008`、`QR_CODE=1011`、`MINI_PROGRAM_CODE=1047`、`TIMELINE_SINGLE_PAGE=1154`。场景类型仍是 `number`，不是封闭 enum；`1154` 是朋友圈**单页模式**，不能把它当成常规完整小程序启动：无登录态，支付、跨页导航、按钮 open-type 和部分媒体/授权接口受限，存储也不与普通模式共用。Web 不伪造启动参数。

## 云开发调研结论（不实现）

`wx.cloud` 是绑定微信小程序身份、AppID 和云环境的客户端能力，云函数、数据库、文件权限及计费另有服务端契约；不是把 Expo 模块别名过去就获得等价服务。云开发另有授权的跨账号环境共享及 Web SDK，本次不实现这些身份/权限适配；朋友圈单页模式访问云资源还要求专门开启未登录访问，不应为消除报错而放宽数据库/文件安全规则。即使微信支付支持云开发统一下单，客户端仍不能持有服务端凭据或把本地回调当作订单权威。

本次不初始化云环境、不添加云 SDK/shim/config、不创建或调用云函数、不读写数据库/Storage，也不部署云资源。未来是否纳入云开发、环境选择和权限模型需另行明确授权；用户仍可在自己已授权的微信业务代码中使用平台接口，但不属于本库已验证能力。

## 验证范围

单测使用 fake wx 验证回调、原生失败、所有模板结果、未知数值场景及更新订阅清理；它们不执行真实系统流程。真实浏览器已运行临时 CLI 产物：四项原生请求均明确不可用，两种 share hook 发出警告，没有微信菜单、原生调用或 `window.open`；分享按钮的普通 tap 和计数器仍有效，计数为 `2`，没有未捕获异常。

编译集成用外部临时工程执行真实 CLI，再通过 `node:vm` 执行生成页面、通过 JSDOM 执行真实 `app.js`；覆盖普通页面及 Expo Router 布局/页面共享 PageContext、定义期配置、状态刷新、Promise 原样传递、卸载恢复、原生错误和更新本地监听清理。`test/wx-integration.test.ts` 还校验公开子路径与声明。

2026-12-03，Node v26.14.0，`npm test` **560/560 通过**；`npm run typecheck` 和 `npm run test:types` 通过。真实微信分享、订阅授权/服务端送达、商户支付/订单校验、更新下载/重启，以及云开发均**未验证**，不能据此宣称已上线可用。

## 官方依据

- [Page 分享回调](https://developers.weixin.qq.com/miniprogram/dev/reference/api/Page.html)、[朋友圈菜单前置条件与单页模式](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/share-timeline.html)
- [订阅消息](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/subscribe-message/wx.requestSubscribeMessage.html?lang=en)
- [微信支付](https://developers.weixin.qq.com/miniprogram/dev/api/payment/wx.requestPayment.html)
- [更新管理器](https://developers.weixin.qq.com/miniprogram/dev/api/base/update/wx.getUpdateManager.html?lang=en)、[方法](https://developers.weixin.qq.com/miniprogram/dev/api/base/update/UpdateManager.html?lang=en)
- [启动参数](https://developers.weixin.qq.com/miniprogram/dev/api/base/app/life-cycle/wx.getLaunchOptionsSync.html)、[场景行为](https://developers.weixin.qq.com/miniprogram/dev/framework/app-service/scene)、[场景清单](https://developers.weixin.qq.com/miniprogram/dev/reference/scene-list.html)
- [云开发概览](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloud/basis/getting-started.html)
