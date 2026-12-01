# 源码调用链

## Expo Web

`expoExport` → `exportAppAsync` → `MetroBundlerDevServer` 的导出与 bundle 入口 → `withMetroMultiPlatformAsync` → `withExtendedResolver` → Metro resolver。页面从 `registerRootComponent` 进入 RNW 的 `AppRegistry.runApplication`，再由 `renderApplication` 调用 React DOM。Expo 58.1.0 包中的 CLI 58.1.22 与 RNW 0.21.4 均能在本地缓存安装树查阅。 [Expo export](https://github.com/expo/expo/tree/sdk-58/packages/%40expo/cli/src/export) · [Expo Metro](https://github.com/expo/expo/tree/sdk-58/packages/%40expo/cli/src/start/server/metro) · [RNW renderApplication](https://github.com/necolas/react-native-web/blob/0.21.4/packages/react-native-web/src/exports/AppRegistry/renderApplication.js)

## RNW View 与 Pressable

`Pressable` → `usePressEvents` → `PressResponder` → View 的 responder props → `useResponderEvents` 和共享 `ResponderSystem`。View → `createElement` → `AccessibilityUtil.propsToAccessibilityComponent` 和 `createDOMProps` → `StyleSheet` / 原子 CSS + inline style → `React.createElement(host, domProps)`。View 的 ref 另外组合 `usePlatformMethods` 和 `useElementLayout`。 [Pressable](https://github.com/necolas/react-native-web/blob/0.21.4/packages/react-native-web/src/exports/Pressable/index.js) · [View](https://github.com/necolas/react-native-web/blob/0.21.4/packages/react-native-web/src/exports/View/index.js) · [createDOMProps](https://github.com/necolas/react-native-web/blob/0.21.4/packages/react-native-web/src/modules/createDOMProps/index.js) · [ResponderSystem](https://github.com/necolas/react-native-web/blob/0.21.4/packages/react-native-web/src/modules/useResponderEvents/ResponderSystem.js)

## Taro React 小程序

```mermaid
flowchart TD
  A[React 18 业务组件] --> B["@tarojs/react reconciler"]
  B --> C["createInstance → TaroDocument.createElement"]
  C --> D["TaroElement / TaroText 与节点变更"]
  D --> E["hydrate / enqueueUpdate"]
  E --> F["performUpdate → Page 或 CustomWrapper setData"]
  F --> G["WXML 模板和微信组件"]
  G --> H["微信事件 → Taro event handler"]
  H --> D2["模拟事件传播与 onClick 等 React 回调"]
  D2 --> B
```

React `createInstance`、`createTextInstance`、`commitUpdate` 从 4.3.3 发布标签读取。Root 批处理和 hydrate 从可读取的 `main` 源码核对，具体 tag 的这两个文件当前未能获取。Taro CLI 生成层和事件入栈还需要从 4.3.3 的实际产物验证。 [reconciler.ts](https://github.com/NervJS/taro/blob/v4.3.3/packages/taro-react/src/reconciler.ts) · [element.ts](https://github.com/NervJS/taro/blob/v4.3.3/packages/taro-runtime/src/dom/element.ts) · [root.ts](https://github.com/NervJS/taro/blob/main/packages/taro-runtime/src/dom/root.ts) · [hydrate.ts](https://github.com/NervJS/taro/blob/main/packages/taro-runtime/src/hydrate.ts)
