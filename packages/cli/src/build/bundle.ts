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

function withTransformFilter(plugin: any) {
  if (!plugin || typeof plugin.transform !== 'function') return plugin;
  const handler = plugin.transform;
  return {
    ...plugin,
    transform: {
      filter: {
        id: {
          include: /\.(?:jsx?|tsx?)$/i,
          exclude: /(?:^|\/)node_modules(?:\/|$)/,
        },
      },
      handler,
    },
  };
}

function createFlowStripPlugin(flowPackages: string[]) {
  if (!flowPackages.length) return null;
  const escaped = flowPackages.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const idPattern = new RegExp(`(?:^|[\\\\/])node_modules[\\\\/](?:${escaped})(?:[\\\\/]|$).*\\.(?:[cm]?jsx?)$`, 'i');
  let babel: any;
  const flowStripVisitor = {
    visitor: {
      TypeAlias(p: any) {
        p.remove();
      },
      InterfaceDeclaration(p: any) {
        p.remove();
      },
      OpaqueType(p: any) {
        p.remove();
      },
      DeclareVariable(p: any) {
        p.remove();
      },
      DeclareFunction(p: any) {
        p.remove();
      },
      DeclareClass(p: any) {
        p.remove();
      },
      DeclareTypeAlias(p: any) {
        p.remove();
      },
      DeclareOpaqueType(p: any) {
        p.remove();
      },
      DeclareInterface(p: any) {
        p.remove();
      },
      DeclareModule(p: any) {
        p.remove();
      },
      DeclareModuleExports(p: any) {
        p.remove();
      },
      DeclareExportDeclaration(p: any) {
        p.remove();
      },
      DeclareExportAllDeclaration(p: any) {
        p.remove();
      },
      Function(p: any) {
        if (p.node.predicate) p.node.predicate = null;
      },
      TypeAnnotation(p: any) {
        p.remove();
      },
      TypeParameterDeclaration(p: any) {
        p.remove();
      },
      TypeParameterInstantiation(p: any) {
        p.remove();
      },
      TypeCastExpression(p: any) {
        p.replaceWith(p.node.expression);
      },
      ClassImplements(p: any) {
        p.remove();
      },
      ImportDeclaration(p: any) {
        if (p.node.importKind === 'type' || p.node.importKind === 'typeof') {
          p.remove();
          return;
        }
        p.node.specifiers = p.node.specifiers.filter((s: any) => s.importKind !== 'type' && s.importKind !== 'typeof');
        if (!p.node.specifiers.length) p.remove();
      },
      ExportNamedDeclaration(p: any) {
        if (p.node.exportKind === 'type') {
          p.remove();
          return;
        }
        if (p.node.specifiers?.length) {
          p.node.specifiers = p.node.specifiers.filter((s: any) => s.exportKind !== 'type');
          if (!p.node.specifiers.length && !p.node.declaration) p.remove();
        }
      },
    },
  };
  return {
    name: 'react-native-weapp-flow-strip',
    transform: {
      filter: { id: { include: idPattern } },
      async handler(code: string, id: string) {
        babel ??= require('@babel/core');
        const result = await babel.transformAsync(code, {
          filename: id,
          configFile: false,
          babelrc: false,
          sourceMaps: true,
          parserOpts: { sourceType: 'unambiguous', plugins: ['flow', 'jsx'] },
          plugins: [flowStripVisitor],
        });
        return result ? { code: result.code, map: result.map } : null;
      },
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
  fonts,
  remoteFontsDir,
  remoteFonts,
  flowPackages,
  staticIslandsPlugin,
  reactCompilerPlugin,
}: any): any {
  const compilerRuntime = reactCompilerPlugin ? require.resolve('react/compiler-runtime') : undefined;
  const flowStripPlugin =
    Array.isArray(flowPackages) && flowPackages.length ? createFlowStripPlugin(flowPackages) : null;
  return {
    cwd,
    input,
    platform,
    tsconfig: true,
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
      mainFields: ['react-native', 'module', 'main'],
      conditionNames: ['react-native', 'import', 'require', 'default'],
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
      ...(flowStripPlugin ? [flowStripPlugin] : []),
      ...(staticIslandsPlugin ? [withTransformFilter(staticIslandsPlugin)] : []),
      ...(reactCompilerPlugin ? [withTransformFilter(reactCompilerPlugin)] : []),
      imagesPlugin(project, assetPrefix, optimizeImages, cwd, fonts, remoteFontsDir, remoteFonts),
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
