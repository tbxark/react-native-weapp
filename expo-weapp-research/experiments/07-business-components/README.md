# 07 业务组件

用受控文本筛选、滚动列表、远程图片、TanStack Query、Zustand 和 wx API 模拟业务页。React 18/19 均为所用状态库的候选，微信交互和默认 online/focus 行为需要测试。

在 [Taro 工程](../04-rn-adapter/weapp) 运行 `pnpm build business`。页面初始使用本地列表并允许过滤和选择。用配置过业务请求合法域名的 AppID 测试 Fetch items，随后检查图片、加载/失败状态和原生窗口宽度。

页面源码及构建入口可检查，Taro 执行尚待依赖。网络请求目标为公开演示端点，选择和过滤数据保存在本地内存。 [版本](../../references/versions.md) · [运行时矩阵](../../docs/wechat-runtime-limits.md) · [安装错误](../../docs/risks-and-blockers.md)
