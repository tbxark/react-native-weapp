import { readFile, lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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

async function loadDynamicExpoConfig(file: string, cwd: string) {
  const resolved = resolve(cwd, file);
  let loaded: any;
  if (/\.(?:ts|tsx|mts|cts)$/i.test(resolved)) {
    const { rolldown } = await import('rolldown');
    const bundle = await rolldown({
      input: resolved,
      cwd,
      platform: 'node',
      external: (id: string) => !id.startsWith('.') && !id.startsWith('/'),
    });
    try {
      const { output } = await bundle.generate({ format: 'cjs' });
      const { createRequire } = await import('node:module');
      const req = createRequire(resolved);
      const mod: any = { exports: {} };
      const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', output[0].code);
      fn(mod.exports, req, mod, resolved, dirname(resolved));
      loaded = mod.exports?.default ?? mod.exports;
    } finally {
      await bundle.close();
    }
  } else {
    const imported = await import(`${pathToFileURL(resolved).href}?t=${Date.now()}`);
    loaded = imported.default ?? imported;
  }
  if (typeof loaded === 'function') loaded = await loaded({ config: {} });
  return loaded?.expo ?? loaded;
}

export async function loadExpoDefines(expoConfig: any, cwd: any, window: any) {
  let expoConfigObject: Record<string, any> = {};
  if (expoConfig && typeof expoConfig === 'object') expoConfigObject = expoConfig.expo ?? expoConfig;
  else if (expoConfig === 'auto') {
    const configDirs = [cwd, dirname(cwd)];
    let found = false;
    for (const dir of configDirs) {
      for (const name of ['app.config.ts', 'app.config.mjs', 'app.config.js', 'app.config.cjs']) {
        const candidate = join(dir, name);
        const exists = await lstat(candidate).then(
          () => true,
          (error: any) => {
            if (error.code === 'ENOENT') return false;
            throw error;
          },
        );
        if (exists) {
          expoConfigObject = await loadDynamicExpoConfig(candidate, dir);
          found = true;
          break;
        }
      }
      if (found) break;
      const text = await readFile(join(dir, 'app.json'), 'utf8').catch(() => '');
      if (text) {
        expoConfigObject = JSON.parse(text).expo ?? {};
        break;
      }
    }
  } else if (typeof expoConfig === 'string') {
    if (/\.(?:[cm]?js|[cm]?ts)$/i.test(expoConfig)) {
      expoConfigObject = await loadDynamicExpoConfig(expoConfig, cwd);
    } else {
      const contents = JSON.parse(await readFile(resolve(cwd, expoConfig), 'utf8'));
      expoConfigObject = contents?.expo ?? contents;
    }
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
