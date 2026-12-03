import { copyFile, cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

const [sourcePath, targetPath, ...extra] = process.argv.slice(2);
if (!sourcePath || !targetPath || extra.length) {
  throw new Error('Usage: node instrument.mjs <mini-program-build> <new-trace-directory>');
}
const source = resolve(sourcePath);
const target = resolve(targetPath);
if (target === source || target.startsWith(source + sep)) {
  throw new Error('Trace directory must be outside the input build');
}

const app = JSON.parse(await readFile(join(source, 'app.json'), 'utf8'));
if (!app.pages?.length) throw new Error('A mini-program app.json with pages is required');
await readFile(join(source, 'app.js'));
await mkdir(target);
for (const name of await readdir(source)) {
  await cp(join(source, name), join(target, name), { recursive: true, force: false, errorOnExist: true });
}
await copyFile(new URL('./recorder.js', import.meta.url), join(target, 'benchmark-recorder.js'));

async function instrument(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      await instrument(file);
    } else if (entry.isFile() && entry.name.endsWith('.js') && entry.name !== 'benchmark-recorder.js') {
      const code = await readFile(file, 'utf8');
      const modulePath = './' + relative(dirname(file), join(target, 'benchmark-recorder.js')).split(sep).join('/');
      const recorder = `require(${JSON.stringify(modulePath)})`;
      const bootstrap = file === join(target, 'app.js') ? `;${recorder}.start();\n` : '';
      if (bootstrap || /\b(?:Page|Component)\s*\(/.test(code)) {
        await writeFile(file, `${bootstrap};(function(Page, Component) {\n${code}\n}).call(this,\n` +
          `  ${recorder}.wrapPage(typeof Page === "function" ? Page : undefined),\n` +
          `  ${recorder}.wrapComponent(typeof Component === "function" ? Component : undefined));\n`);
      }
    }
  }
}

await instrument(target);
const project = {
  appid: 'touristappid',
  compileType: 'miniprogram',
  projectname: 'expo-weapp-native-benchmark-trace',
};
await writeFile(join(target, 'project.config.json'), JSON.stringify(project, null, 2) + '\n');
