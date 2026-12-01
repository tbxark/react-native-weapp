import { readFile, writeFile } from 'node:fs/promises';

const output = new URL('./dist-layout/', import.meta.url);
const html = await readFile(new URL('index.html', output), 'utf8');

await writeFile(new URL('preview.html', output), html.replaceAll('src="/_expo/', 'src="./_expo/'));
await writeFile(new URL('phone.html', output), `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Expo Web · 390 px 布局对照</title>
<style>
  body { display: grid; place-items: center; min-height: 100vh; margin: 0; background: #d8d4c8; }
  iframe { width: min(390px, 100vw); height: min(754px, 100vh); border: 0; border-radius: 18px; }
</style>
<iframe title="北岛咖啡 · 经营概览" src="./preview.html"></iframe>
</html>
`);
