# 图片优化与包体积

微信小程序主包上限 2MB，图片资产往往占大头。配置 `optimizeImages` 可在构建时用 [sharp](https://sharp.pixelplumbing.com/)（需自行安装：`npm install -D sharp`）重压缩 PNG/JPEG 资产：

```js
export default {
  optimizeImages: true,                          // 保持原格式重压缩，质量 80
  // 或 { quality: 75 }                           // 自定义质量（1-100）
  // 或 { format: 'webp', quality: 80 }           // 转 webp，体积最小
};
```

- PNG 经 palette 量化、JPEG 经 mozjpeg 重编码，实测一个真实应用的照片资产 2259KB → 708KB（保持格式）或 573KB（webp），整包 3.2MB → 1.4MB。
- webp 已在微信开发者工具模拟器中验证可正常渲染（含透明通道，见 [`wx-api-verification.md`](wx-api-verification.md)）；真机未验证，介意兼容可用默认的保持格式模式。
- `sharp` 优先从当前项目解析。一个进程可以使用各项目自己的安装分别构建。
- GIF（可能带动画）、SVG、webp 输入不处理，按字节原样拷贝；尺寸不变。
- 文件名哈希按优化后的字节计算，长期缓存安全。
- sharp 优先从用户项目解析（兼容 pnpm monorepo），找不到时回退库自身安装；都没有则报错提示安装。

更大型的应用应考虑微信分包（subpackages），本库暂不支持。
