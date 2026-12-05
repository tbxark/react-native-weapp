#!/usr/bin/env node
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildWeapp, watchWeapp } from './build.js';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: react-native-weapp [dev] [weapp.config.mjs] [--watch]');
} else {
  try {
    let watchMode = false;
    const positionals: string[] = [];
    for (const arg of args) {
      if (arg === '--watch' || arg === '-w') watchMode = true;
      else if (arg.startsWith('-')) throw new Error('Usage: react-native-weapp [dev] [weapp.config.mjs] [--watch]');
      else positionals.push(arg);
    }
    if (positionals[0] === 'dev') {
      watchMode = true;
      positionals.shift();
    }
    if (positionals.length > 1) throw new Error('Usage: react-native-weapp [dev] [weapp.config.mjs] [--watch]');
    const configFile = positionals[0] ?? 'weapp.config.mjs';
    const configPath = resolve(configFile);
    const { default: config } = await import(pathToFileURL(configPath).href);
    if (!config || typeof config !== 'object') throw new Error('The config must default-export an object.');
    const cwd = dirname(configPath);
    if (watchMode) {
      const handle = await watchWeapp(config, cwd, {
        onBuild({ output, webOutput }) {
          console.log(`WeChat Mini Program built at ${output}`);
          if (webOutput) console.log(`Web build at ${webOutput}`);
        },
        onError(error) {
          console.error(error);
        },
      });
      console.log('Watching for changes...');
      const stop = () => {
        void handle.close().finally(() => process.exit(0));
      };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    } else {
      const output = await buildWeapp(config, cwd);
      console.log(`WeChat Mini Program built at ${output}`);
      if (config.web) {
        const web = config.web === true ? {} : config.web;
        console.log(`Web build at ${resolve(cwd, web.outDir ?? 'dist-web')}`);
      }
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
