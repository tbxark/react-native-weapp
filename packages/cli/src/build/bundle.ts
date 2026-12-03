import { createRequire } from 'node:module';
import { sourceExtensions } from './source-extensions.js';
import { imagesPlugin } from './assets.js';
import { modulePolicyPlugin } from './module-policy.js';
import { components, routerRuntime, wxRuntime } from './paths.js';

const require = createRequire(new URL('../build.js', import.meta.url));
const routerManifestSpecifier = 'react-native-weapp:router-manifest';
const emptyManifest = { routes: [], notFound: null, tabs: [] };

function routerManifestPlugin(manifest: any) {
  const jsonText = JSON.stringify(manifest ?? emptyManifest);
  return {
    name: 'react-native-weapp-router-manifest',
    resolveId(source: any) {
      if (source === routerManifestSpecifier) return { id: '\0react-native-weapp:router-manifest' };
      return null;
    },
    load(id: any) {
      if (id === '\0react-native-weapp:router-manifest') {
        return {
          code: `import { setManifest } from ${JSON.stringify(routerRuntime)};\nconst manifest = ${jsonText};\nsetManifest(manifest);\nexport default manifest;\n`,
          moduleType: 'js',
        };
      }
    },
  };
}

export function bundleConfig({
  cwd,
  input,
  project,
  platform,
  assetPrefix,
  constants,
  alias,
  exclude,
  unknownDeep,
  missingExports,
  shimAliases,
  usedShims,
  stubbedModules,
  manifest,
  optimizeImages,
  staticIslandsPlugin,
  reactCompilerPlugin,
}: any): any {
  const compilerRuntime = reactCompilerPlugin ? require.resolve('react/compiler-runtime') : undefined;
  return {
    cwd,
    input,
    platform,
    transform: {
      jsx: 'react-jsx',
      target: 'es2018',
      define: {
        'process.env.NODE_ENV': '"production"',
        ...constants,
        __RN_WEAPP_WEB__: platform === 'browser' ? 'true' : 'false',
      },
    },
    resolve: {
      mainFields: ['module', 'main'],
      extensions: [...sourceExtensions, '.json'],
      alias: {
        'react-native': components,
        'react-native-weapp/wx$': wxRuntime,
        ...(platform === 'neutral' && constants.__RN_WEAPP_METRICS__ === 'true'
          ? { 'react-reconciler$': require.resolve('react-reconciler/cjs/react-reconciler.profiling.js') }
          : {}),
        ...(compilerRuntime ? { 'react/compiler-runtime$': compilerRuntime } : {}),
        'react/jsx-dev-runtime': require.resolve('react/jsx-dev-runtime'),
        'react/jsx-runtime': require.resolve('react/jsx-runtime'),
        react: require.resolve('react'),
      },
    },
    shimMissingExports: true,
    plugins: [
      modulePolicyPlugin({ cwd, alias, exclude, unknownDeep, shimAliases, usedShims, stubbedModules, compilerRuntime }),
      ...(staticIslandsPlugin ? [staticIslandsPlugin] : []),
      ...(reactCompilerPlugin ? [reactCompilerPlugin] : []),
      imagesPlugin(project, assetPrefix, optimizeImages, cwd),
      routerManifestPlugin(manifest),
    ],
    onwarn(warning: any, warn: any) {
      if (warning.code === 'UNRESOLVED_IMPORT')
        throw new Error(`${warning.message} (add it to \`alias\` or \`exclude\` if it is native-only)`);
      if (
        warning.code === 'IMPORT_IS_UNDEFINED' ||
        warning.code === 'MISSING_EXPORT' ||
        warning.code === 'SHIMMED_EXPORT'
      ) {
        const modules =
          warning.exporter === components
            ? ['react-native']
            : Object.entries(shimAliases)
                .filter(([name, path]) => usedShims.has(name) && path === warning.exporter)
                .map(([name]) => name);
        if (modules.length && typeof warning.binding === 'string') {
          for (const module of modules) {
            if (!missingExports.has(module)) missingExports.set(module, new Set<string>());
            missingExports.get(module).add(warning.binding);
          }
          return;
        }
      }
      if (warning.code === 'PARSE_ERROR' && /Flow is not supported/.test(warning.message)) {
        throw new Error(
          `${warning.message}\nThis package ships Flow-typed source. Add it to \`alias\` (with a shim) or \`exclude\` in your weapp config.`,
        );
      }
      warn(warning);
    },
  };
}

export async function writeBundle(bundle: any, options: any, inspect?: any) {
  try {
    const result = await bundle.write(options);
    if (inspect) inspect(result);
  } catch (error: any) {
    const text = [error?.message, ...(error?.errors ?? []).map((item: any) => item?.message)]
      .filter(Boolean)
      .join('\n');
    if (text.includes('Flow is not supported')) {
      throw new Error(
        `${error.message}\nThis package ships Flow-typed source. Add it to \`alias\` (with a shim) or \`exclude\` in your weapp config.`,
      );
    }
    throw error;
  } finally {
    await bundle.close();
  }
}
