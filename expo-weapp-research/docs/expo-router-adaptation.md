# Expo Router 适配

SDK 58 Expo Router 入口由 `_ctx.*.js` 使用 `require.context` 枚举文件，`getRoutesCore.getRoutes` 建文件树后实现 `_layout` 展平、分组、动态段和路由节点构建。`generateDynamic` 提取动态约定，`resolveHref` 将对象型参数写入路径和 query。`expo-router@58.0.33` 已将导航代码放在自己的包内，依赖树里没有公开 `@react-navigation/native` 入口。React Navigation 的 JS routers 仍可作为单页面方案候选，native stack、screens、linking 和视图需要宿主接入。 [Route tree](https://github.com/expo/expo/blob/sdk-58/packages/expo-router/src/getRoutesCore.ts) · [Href](https://github.com/expo/expo/blob/sdk-58/packages/expo-router/src/link/href.ts) · [SDK 56 Router 变更](https://expo.dev/changelog/sdk-56) · [React Navigation routers](https://github.com/react-navigation/react-navigation/tree/main/packages/routers)

| 功能 | A 原生页面 | B 单 React 页面 | C 混合 |
|---|---|---|---|
| Stack 与返回 | route ID 映射 navigateTo/redirectTo/navigateBack/reLaunch | JS stack，需接微信页面退出 | 先短栈内退，再由原生页面返回 |
| Tabs | 生成 tabBar，switchTab 有独立行为 | 自行渲染及管理状态 | 主层使用原生 tab，内层管理局部 |
| Nested Layout | 每页重建 provider，跨页数据提到 app 或 store | 通常保持活跃 provider | 同一原生页可保持 Context |
| Dynamic Routes | 固定 WXML 入口 + query 参数 | JS 路径匹配 | 两层统一 href 编解码 |
| Route Groups | 生成 manifest 时隐藏分组名并检测冲突 | 沿用路由树语义 | 生成时标明宿主边界 |
| Link、Redirect | 把 href 转换为原生路由的策略 | React 内部跳转 | 先判断所属宿主 |
| useRouter、useLocalSearchParams | 把栈命令交给微信，参数由 page onLoad 提供 | React Context/导航状态 | 同接口根据当前宿主分发 |
| Navigation Context | 每页实例，需另外共享状态 | 可共用 Context | 两层栈与 provider 边界 |
| Deep Linking、分享、冷启动 | 原生 page path 与 query，可编译映射 | 外层页面读参数后恢复内部位置 | 分享路径保留 host + internal location |
| 生命周期 | 使用 onLoad/onShow/onHide/onUnload | 内页用 React activation 模拟 | 区分页面栈与内层栈 |
| 页面栈限制 | 跳转与回退要尊重容器规则 | 内层栈自行限流，退出仍由微信控制 | 管理两种栈及错误回退 |
| 分包 | 构建时按路由边界生成 | JS 延迟加载需另建分包预加载映射 | 原生顶层按需分包 |

模式 A 最容易兑现微信默认返回、分享和分包，初期只做文件路由扫描与固定入口。编译输出包括 pages、page config、tabBar、subpackages 和 href 表。模式 B 能保留复杂共享状态，微信侧可见页面身份都归到一个入口。模式 C 可按业务需求减少原生导航次数，但需要一次定义入口恢复、返回优先级与埋点的双层协议。

实验 06 共享 `HomeScreen` 和 `DetailScreen`，两版统一 `useRouter`、`useLocalSearchParams` import。独立 renderer 的原生版在 Node VM 和微信开发者工具模拟器注册两个 Page，验证了详情参数、详情独立的 `Layout` 和返回后保留首页状态。单页面版通过 Node VM 验证 Context 切换组件，详情和返回后的首页共享同一个 `Layout`。通用文件扫描、Stack/Tabs、分享路径与真机生命周期仍待验证。 [实验 06](../experiments/06-expo-router/README.md)
