# 性能基准

实验 08 的每个页面初始显示计数 0。测试先点击 `Increment`，待计数变成 1 后再点击 `Show 100 rows`。原生工程与三个 Taro 构建模式复用同一份 100 行数据，每行包含中文以校验 UTF-8 载荷统计。标准 Taro 模式使用 Taro 的 `View`、`Text` 和 `onClick`，另外两条路线分别解析到 RNW 和 RN Adapter。独立 Reconciler 对照也使用同一份 React 页面。 [构建和采集命令](../experiments/08-benchmark/README.md)

## 产物与写入

macOS、Node 26.13.1。文件体积在未插桩的输出上统计，排除 sourcemap、dotfile 和开发工具项目设置。写入来自插桩产物在 Node VM 的执行。VM 模拟 `Page`、`setData` 及其回调，用实际传给宿主的 UTF-8 JSON 复核日志。每个阶段以“次数 / 字节”表示。

| 路线与模式 | JS / 输出文件字节 | 首次数据写入 | 计数更新 | 100 行列表 |
|---|---:|---:|---:|---:|
| 原生微信，未打包源码 | 443 / 912 | 0 / 0 | 1 / 11 | 1 / 1,902 |
| 标准 Taro，开发 / 生产 | Unverified | Unverified | Unverified | Unverified |
| RNW + Taro，开发 / 生产 | Unverified | Unverified | Unverified | Unverified |
| RN Adapter + Taro，开发 / 生产 | Unverified | Unverified | Unverified | Unverified |
| RN Adapter + 独立 Reconciler，生产 | 146,945 / 149,720 | 1 / 872 | 1 / 872 | 1 / 24,875 |
| RN Adapter + 独立 Reconciler，开发 | 696,922 / 699,697 | 1 / 872 | 1 / 872 | 1 / 24,875 |

原生版初值随 Page 注册，独立 Reconciler 首次挂载和后续每次更新均写入整棵视图树。原生版挂载 100 行时传入字符串数组，独立 Reconciler 同时传入行容器、文本节点及节点属性。表中体积是文件字节，实际上传包体积与压缩效果待测。

此前的计数和窗口宽度冒烟实验使用不同页面。原生冒烟页 JS 为 196 字节，输出文件为 697 字节，独立 Reconciler 生产版分别为 147,246 和 150,021 字节。独立版计数器已在 DevTools 显示并完成两次点击和原生 API 调用。Expo Web 的 Metro 生产输出约为 373 KB，JSDOM 计数交互通过。 [计数器对照](../experiments/09-reconciler-control/README.md)

## 微信运行时采集

`instrument.mjs` 把产物复制到新的可导入目录，在 app 入口记时间，并在 Page 的 `onLoad` 与 Component 的 `attached` 包装实例 `setData`。每条采样记录动作、调用作用域、提交时间、UTF-8 JSON 字节、回调时间。Taro 源码表明，初次渲染向 Page 提交，更新还可能向 CustomWrapper 提交。Taro 构建产物生成后需用真实运行日志复核两类调用的覆盖情况。 [Taro RootElement 批处理](https://github.com/NervJS/taro/blob/main/packages/taro-runtime/src/dom/root.ts#L129)

| 指标 | 同环境采样方法 | 已有证据 |
|---|---|---|
| 冷启动 | 在微信工具的性能分析中，从启动操作采到首屏，按同一基础库和设备状态复测。插桩另记录 JS app 入口至 `onReady` | VM 校验字段与事件顺序，微信耗时待测 |
| 首次渲染 | 记录 Page 的 `onLoad` 至 `onReady`，再用工具的首屏记录核对 | 生命周期时间是代理指标，微信耗时待测 |
| 状态更新 | 点击 Increment 后取对应 `increment` 的 setData 提交和完成回调时间 | VM 验证写入及回调归属，微信耗时待测 |
| 列表渲染 | 待计数更新后点击 Show 100 rows，核对 100 行标签与对应 `show-list` 完成回调 | VM 验证最终数据和载荷，微信视图耗时待测 |
| 内存 | 用同一工具和设备配置记录基线、列表前后与峰值，注明运行条件 | Unverified |

插桩包含序列化和日志开销。对比耗时时保持基础库、设备、构建模式和采集工具一致，并保存未插桩的性能记录。同一设备上对每个可启动变体独立采样，保留样本分布。三条 Taro 路线目前只验证到共享源码的准备阶段，当前记录不足以完成 Taro 性能排序。
