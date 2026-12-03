# 08 性能基准

负载固定为初始计数 0、一次计数更新和一次添加 100 行。每行显示一个含中文的标签。原生与 React 页面复用相同数据，三个 Taro 变体使用相同 React 页面，按构建目标解析宿主组件。

## 已验证的离线对照

安装[独立 Reconciler](../09-reconciler-control/README.md) 的依赖后，在本目录运行以下命令。测试构建原生、独立生产版和独立开发版，执行生成的 JS，校验状态、列表标签和 setData 采集。

```sh
node --test benchmark.test.mjs native-smoke.test.mjs
node size.mjs dist-native ../09-reconciler-control/dist-benchmark ../09-reconciler-control/dist-benchmark-dev
```

## Taro 对照

安装 Taro 工程的依赖后，从本目录执行以下命令。构建脚本串行产生每个目标的开发和生产输出。

```sh
(
  cd ../04-rn-adapter/weapp
  for variant in baseline rnw adapter; do
    WEAPP_OUTPUT="dist-benchmark-$variant-prod" node run.mjs "benchmark-$variant" || exit
    WEAPP_OUTPUT="dist-benchmark-$variant-dev" node run.mjs "benchmark-$variant" --dev || exit
  done
) && node size.mjs dist-native ../04-rn-adapter/weapp/dist-benchmark-*
```

当前只验证了 `node run.mjs benchmark-<variant> --prepare`，三个变体复制相同的页面和列表数据。Taro npm 安装错误见[阻塞记录](../../docs/risks-and-blockers.md)。

## 微信开发者工具采集

在本目录执行 `node instrument.mjs dist-native dist-trace-native`。对其他变体传入各自的原始产物和一个新的输出目录，导入生成的目录。按顺序观察首屏、点击 Increment、确认 Count 变为 1、点击 Show 100 rows，并在列表渲染后保存控制台最后一条 `[expo-weapp-benchmark]` JSON。每个开发或生产变体重复相同操作。原包体在插桩前统计，在工具里另外保存首屏、冷启动和内存记录。

采集器已在原生及独立 Reconciler 产物的 Node VM 测试中运行。微信宿主的时延、内存和 Taro 对照结果仍待采集。 [数据与口径](../../docs/performance-benchmark.md) · [版本](../../references/versions.md)
