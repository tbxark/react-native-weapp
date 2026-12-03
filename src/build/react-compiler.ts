import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const library = fileURLToPath(new URL('../', import.meta.url));

function realPath(path: string) {
  try { return realpathSync(path); } catch { return null; }
}

function containsPath(parent: string, path: string) {
  const child = relative(parent, path);
  return child === '' || (!isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`));
}

function hasNodeModules(path: string) {
  return path.split(/[\\/]/).includes('node_modules');
}

export function createReactCompilerPlugin({ cwd, excludePaths }: { cwd: string; excludePaths: string[] }) {
  const project = realPath(cwd);
  if (!project) throw new Error('cwd must exist');
  const excluded = [...excludePaths, library].map(path => {
    const logical = resolve(cwd, path);
    return [logical, realPath(logical) ?? logical];
  });
  let babel: any;
  let compiler: any;
  return {
    name: 'react-native-weapp-react-compiler',
    async transform(code: string, id: string) {
      if (!isAbsolute(id) || /[?#\0]/.test(id) || !/\.(?:jsx?|tsx?)$/i.test(id) || hasNodeModules(id)) return null;
      const actual = realPath(id);
      if (!actual || !containsPath(project, actual) || hasNodeModules(actual) ||
          excluded.some(([logical, physical]) => containsPath(logical, id) || containsPath(physical, actual))) return null;
      babel ??= require('@babel/core');
      compiler ??= require('babel-plugin-react-compiler').default;
      const plugins = ['jsx', ...(/\.tsx?$/i.test(id) ? ['typescript'] : [])];
      try {
        const result = await babel.transformAsync(code, {
          filename: id,
          configFile: false,
          babelrc: false,
          sourceMaps: true,
          parserOpts: { sourceType: 'module', plugins },
          plugins: [[compiler, { target: '19', compilationMode: 'infer', panicThreshold: 'none' }]],
        });
        return { code: result.code, map: result.map };
      } catch (error: any) {
        // Rolldown accepts some CommonJS syntax that Babel's module parser rejects.
        if (error.code === 'BABEL_PARSE_ERROR') return null;
        throw error;
      }
    },
  };
}
