#!/usr/bin/env node
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildWeapp } from '../dist/build.js';

const [configFile = 'weapp.config.mjs', ...extra] = process.argv.slice(2);
if (configFile === '--help' || configFile === '-h') {
  console.log('Usage: react-native-weapp [weapp.config.mjs]');
} else {
  try {
    if (extra.length) throw new Error('Usage: react-native-weapp [weapp.config.mjs]');
    const configPath = resolve(configFile);
    const { default: config } = await import(pathToFileURL(configPath).href);
    if (!config || typeof config !== 'object') throw new Error('The config must default-export an object.');
    const cwd = dirname(configPath);
    const output = await buildWeapp(config, cwd);
    console.log(`WeChat Mini Program built at ${output}`);
    if (config.web) {
      const web = config.web === true ? {} : config.web;
      console.log(`Web build at ${resolve(cwd, web.outDir ?? 'dist-web')}`);
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
