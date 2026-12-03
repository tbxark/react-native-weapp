import { readFile, lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

function publicExpoConfig(config: any) {
  const result = { ...config };
  delete result._internal;
  delete result.hooks;
  for (const platform of ['ios', 'android']) {
    if (result[platform] && typeof result[platform] === 'object') {
      result[platform] = { ...result[platform] };
      delete result[platform].config;
    }
  }
  if (result.updates && typeof result.updates === 'object') {
    result.updates = { ...result.updates };
    delete result.updates.codeSigningCertificate;
    delete result.updates.codeSigningMetadata;
  }
  return result;
}

export async function environmentDefines(cwd: any, enabled: any) {
  const defines: Record<string, string> = { 'process.env.NODE_ENV': '"production"' };
  if (!enabled) return defines;
  defines['process.env'] = '{}';
  defines.__DEV__ = 'false';
  const files = ['.env', '.env.local'];
  const values: Record<string, any> = {};
  for (const file of files) {
    const text = await readFile(join(cwd, file), 'utf8').catch((error: any) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    Object.assign(values, parseEnv(text));
  }
  for (const [key, value] of Object.entries(values)) {
    if (key.startsWith('EXPO_PUBLIC_') && process.env[key] === undefined)
      defines[`process.env.${key}`] = JSON.stringify(String(value));
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('EXPO_PUBLIC_')) defines[`process.env.${key}`] = JSON.stringify(String(value));
  }
  return defines;
}

export async function loadExpoDefines(expoConfig: any, cwd: any, window: any) {
  let expoConfigObject: Record<string, any> = {};
  if (expoConfig && typeof expoConfig === 'object') expoConfigObject = expoConfig.expo ?? expoConfig;
  else if (typeof expoConfig === 'string') {
    const contents = JSON.parse(await readFile(resolve(cwd, expoConfig), 'utf8'));
    expoConfigObject = contents?.expo ?? contents;
    if (!expoConfigObject || typeof expoConfigObject !== 'object' || Array.isArray(expoConfigObject)) {
      throw new Error('expoConfig JSON must contain an Expo configuration object.');
    }
  } else {
    const configDirs = [cwd, dirname(cwd)];
    for (const dir of configDirs) {
      const text = await readFile(join(dir, 'app.json'), 'utf8').catch(() => '');
      if (text) {
        expoConfigObject = JSON.parse(text).expo ?? {};
        break;
      }
    }
    const dynamicConfigs = await Promise.all(
      configDirs.flatMap((dir: any) =>
        ['app.config.js', 'app.config.ts', 'app.config.mjs', 'app.config.cjs'].map((name: any) =>
          lstat(join(dir, name)).then(
            () => true,
            (error: any) => {
              if (error.code === 'ENOENT') return false;
              throw error;
            },
          ),
        ),
      ),
    );
    if (dynamicConfigs.some(Boolean))
      console.warn(
        '[react-native-weapp] Dynamic Expo configuration is not loaded automatically; set expoConfig explicitly with expo/config.',
      );
  }
  if (!expoConfigObject || typeof expoConfigObject !== 'object' || Array.isArray(expoConfigObject)) {
    throw new Error('expoConfig must contain an Expo configuration object.');
  }
  return {
    __RN_WEAPP_EXPO_CONFIG__: JSON.stringify(publicExpoConfig(expoConfigObject)),
    __RN_WEAPP_CUSTOM_NAV__: window?.navigationStyle === 'custom' ? 'true' : 'false',
  };
}
