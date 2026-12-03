import { cp, copyFile, rm } from 'node:fs/promises';

const output = new URL('./dist-native/', import.meta.url);
await rm(output, { recursive: true, force: true });
await cp(new URL('./native/', import.meta.url), output, { recursive: true });
for (const [source, destination] of [
  ['native-workload.js', 'index.js'],
  ['native-workload.wxml', 'index.wxml'],
  ['workload/rows.js', 'rows.js'],
]) {
  await copyFile(new URL(source, import.meta.url), new URL(`pages/index/${destination}`, output));
}
