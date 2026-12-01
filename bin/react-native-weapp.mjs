#!/usr/bin/env node
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildWeapp } from '../src/build.js';

const [configFile = 'weapp.config.mjs', ...extra] = process.argv.slice(2);
if (configFile === '--help' || configFile === '-h') {
  console.log('Usage: react-native-weapp [weapp.config.mjs]');
} else {
  try {
    if (extra.length) throw new Error('Usage: react-native-weapp [weapp.config.mjs]');
    const configPath = resolve(configFile);
    const { default: config } = await import(pathToFileURL(configPath).href);
    if (!config || typeof config !== 'object') throw new Error('The config must default-export an object.');
    const output = await buildWeapp(config, dirname(configPath));
    console.log(`WeChat Mini Program built at ${output}`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
