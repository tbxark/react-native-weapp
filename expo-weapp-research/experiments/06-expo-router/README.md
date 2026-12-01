# 06 Expo Router 文件路由契约

验证两个根路由策略对动态参数、返回和 Layout Context 的影响。两种构建复用同一组页面及 hook imports，路由由本地实验 adapter 实现。

在 [Taro 工程](../04-rn-adapter/weapp) 依次执行 `pnpm build router-native` 与 `pnpm build router-single`。打开首页，增加 Layout count，打开商品 `sku / 42`，检查详情页的参数和 count，然后返回验证首页状态。先用 `--prepare` 验证两种 `app.config.ts` 页面清单。

独立 renderer 对照通过 `node build.mjs router-native` 和 `node build.mjs router-single` 生成两个小程序工程。Node VM 验证原生版发起 `/pages/detail/index?id=sku%20%2F%2042`，详情初始 Layout count 0，返回后首页仍显示 1。单页版使用同一个 Page，详情和返回后的首页均显示 count 1。

微信开发者工具 2.02.2609250 游客模式，iPhone 12/13 (Pro) 模拟器复验原生版。首页计数从 0 更新到 1，详情页路径为 `pages/detail/index`，界面显示 `Product sku / 42 · Layout count 0`，返回 `pages/index/index` 后首页显示 `Home · Layout count 1`。单页版的模拟器验证在导入阶段遇到超时，Taro 和真机待测。 [对照命令](../09-reconciler-control/README.md) · [路由结论](../../docs/expo-router-adaptation.md) · [安装错误](../../docs/risks-and-blockers.md)
