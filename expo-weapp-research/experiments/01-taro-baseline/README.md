# 01 标准 Taro React

使用 Taro 的 View/Text、React 18 useState 和 onClick 作为小程序基线。假设官方模板能生成原生页面，点击后由 renderer 提交计数更新。

在 [Taro 工程](../04-rn-adapter/weapp) 中安装依赖后运行 `pnpm build baseline`。导入工程后点击 Increment 并确认 Count 从 0 到 1。环境与版本见[版本表](../../references/versions.md)。

源码和 staging 入口已就绪。Taro 依赖未能在本机安装。执行结果和编译原始错误见[阻塞记录](../../docs/risks-and-blockers.md)。该样例预计可作为 02、03、04 的对照，尚无官方 runner 的实际生产包。
