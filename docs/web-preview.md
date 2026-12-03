# 浏览器预览构建

配置 `web: true` 或 `web: { outDir: 'dist-web', title: '我的应用' }` 后，CLI 会同时生成可用浏览器打开的 `index.html` 和单文件 `app.js`。小程序与 Web 的输出目录名须在忽略大小写后仍不同。CLI 会检查两个目录是否都可替换，再更新产物。如果更新中途失败，CLI 会尝试恢复原有产物。发布期间每个输出目录都有独立锁，其他使用同一目录的构建会收到错误。进程异常退出后若留下锁，确认发布进程已结束后可删除错误中指明的锁目录。

Web 路由使用 `#/pages/index/index?name=x` 形式的 hash。Web 路由切换会重新挂载页面，返回后页面本地 state 可能重置，不能代替微信页面栈验证。Web 端在 DOM 提交后应用 `TextInput` 的 `autoFocus`、`focus()` 和 `blur()`。Web 开关以 React 提交的 `value` 为准。Web 端暂不支持下拉刷新；`Platform.OS` 目前仍固定为 `weapp`，不会改变 `.weapp.*` 模块解析。
