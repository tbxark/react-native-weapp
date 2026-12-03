# Expo Router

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
