import { cp, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { rolldown, watch } from 'rolldown';
import { hosts } from '@react-native-weapp/host-spec';
import { animWxsSource, entrySource, segmentEntrySource, templatesSource } from './template.js';
import { createStaticIslandsPlugin } from './static-islands-compiler.js';
import { createReactCompilerPlugin } from './react-compiler.js';
import { bundleConfig, writeBundle } from './bundle.js';
import { environmentDefines } from './constants.js';
import { generatedMarker, json } from './output.js';
import { pageRuntime, segmentRuntime, routerPageRuntime, staticIslandsRuntime } from './paths.js';

const hostTags = Object.keys(hosts);

function appWxss(backgroundColor: any, allowedHosts?: Set<string>) {
  const activeTags = allowedHosts ? hostTags.filter((tag) => allowedHosts.has(tag)) : hostTags;
  return [
    `page { height: 100%; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: 14px; color: #000;${backgroundColor ? ` background-color: ${backgroundColor};` : ''} }`,
    ...activeTags.map((tag: any) => `${tag} { box-sizing: border-box; }`),
    'input, textarea, button { font-family: inherit; font-size: inherit; }',
    '.rnw-root { height: 100%; display: flex; flex-direction: column; position: relative; overflow: hidden; box-sizing: border-box; }',
    '.rnw-view { display: flex; flex-direction: column; flex-shrink: 0; min-height: 0; min-width: 0; position: relative; }',
    '.rnw-scroll { display: flex; flex-direction: column; flex-grow: 1; flex-shrink: 1; min-height: 0; min-width: 0; position: relative; }',
    ...activeTags.map((tag: any) => `.rnw-pe-none ${tag} { pointer-events: none !important; }`),
    ...activeTags.map((tag: any) => `.rnw-box-none ${tag} { pointer-events: auto; }`),
    ...activeTags.map((tag: any) => `.rnw-box-only ${tag} { pointer-events: none !important; }`),
    '@keyframes rn-weapp-spin { to { transform: rotate(360deg); } }',
    '',
  ].join('\n');
}

function appScript(hideTabBar: any) {
  return `App({
  rnWeappAppState: 'active',
  onShow() {
    this.rnWeappAppState = 'active';${
      hideTabBar
        ? `
    if (typeof wx !== 'undefined' && typeof wx.hideTabBar === 'function') wx.hideTabBar({ animation: false, fail() {} });`
        : ''
    }
  },
  onHide() {
    this.rnWeappAppState = 'background';
  },
});
`;
}

function collectReferencedShapes(output: any) {
  const referencedShapes = new Set<any>();
  for (const chunk of output) {
    if (chunk.type === 'chunk') {
      for (const match of chunk.code.matchAll(/s[0-9a-f]{16}/g)) referencedShapes.add(match[0]);
    }
  }
  return referencedShapes;
}

function collectReferencedHosts(output: any) {
  const referenced = new Set<string>(['view', 'text']);
  const optionalTags = hostTags.filter((tag) => !referenced.has(tag));
  const patterns = new Map(optionalTags.map((tag) => [tag, new RegExp(`['"\`]${tag}['"\`](?!\\s*:)`)]));
  for (const chunk of output) {
    if (chunk.type !== 'chunk') continue;
    for (const tag of optionalTags) {
      if (referenced.has(tag)) continue;
      if (patterns.get(tag)!.test(chunk.code)) {
        referenced.add(tag);
      }
    }
  }
  return referenced;
}

async function prepareBundleTarget({
  targetDir,
  staging,
  stagingPrefix,
  urlPrefix,
  cwd,
  pages,
  share,
  unit,
  rpxRatio,
  alias,
  exclude,
  define,
  env,
  unknownDeep,
  missingExports,
  shimAliases,
  usedShims,
  stubbedModules,
  expoDefines,
  routeData,
  manifest,
  optimizeImages,
  fonts,
  remoteFontsDir,
  remoteFonts,
  flowPackages,
  nativeComponents = [],
  reactCompiler,
  initialRenderingCache,
  renderOptimization,
  experimental = {},
  excludePaths,
  subpackageDirs,
}: any) {
  await mkdir(targetDir, { recursive: true });
  const entryFiles: Record<string, any> = {};
  const templatePath = `${urlPrefix}templates/node.wxml`;
  const segmentUsingPath = `${urlPrefix}components/rn-segment/index`;
  const usingComponents: Record<string, string> = {};
  for (const comp of nativeComponents) {
    if (comp.localDir) {
      const destDir = join(targetDir, 'wx-components', comp.tag);
      await cp(comp.localDir, destDir, { recursive: true });
      usingComponents[comp.tag] = `${urlPrefix}wx-components/${comp.tag}/${comp.entryName}`;
    } else {
      usingComponents[comp.tag] = comp.path;
    }
  }
  const customHostManifest = Object.fromEntries(
    nativeComponents.map((comp: any) => [
      comp.tag,
      { ...(comp.props ? { props: comp.props } : {}), ...(comp.events ? { events: comp.events } : {}) },
    ]),
  );
  const template = entrySource(templatePath);
  const segmentTemplate = segmentEntrySource(templatePath);
  const segmentEntry = join(staging, `${stagingPrefix}-segment-entry.js`);
  const segmentComponent = join(targetDir, 'components/rn-segment/index');
  await mkdir(dirname(segmentComponent), { recursive: true });
  await mkdir(join(targetDir, 'templates'), { recursive: true });
  await Promise.all([
    writeFile(
      segmentEntry,
      `import { createSegmentComponent } from ${JSON.stringify(segmentRuntime)};
Component(createSegmentComponent());
`,
    ),
    writeFile(`${segmentComponent}.wxml`, segmentTemplate),
    json(`${segmentComponent}.json`, {
      component: true,
      usingComponents: { 'rn-segment': segmentUsingPath, ...usingComponents },
    }),
  ]);
  entryFiles['components/rn-segment/index'] = segmentEntry;
  for (const [route, entry, relativeRoute] of pages) {
    const outRoute = relativeRoute ?? route;
    const entryFile = join(staging, `${stagingPrefix}-entry-${Object.keys(entryFiles).length}.js`);
    const page = join(targetDir, outRoute);
    await mkdir(dirname(page), { recursive: true });
    let entryCode: any;
    const data = routeData?.get(route);
    const pageRuntimeCache =
      initialRenderingCache === 'dynamic' && experimental?.renderer !== 'skyline' ? 'dynamic' : undefined;
    const suspendFlag = renderOptimization?.suspendHiddenUpdates === true;
    const extraPageOpts = `${pageRuntimeCache ? `, initialRenderingCache: ${JSON.stringify(pageRuntimeCache)}` : ''}${suspendFlag ? ', suspendHiddenUpdates: true' : ''}`;
    if (data) {
      const record = JSON.stringify({
        name: data.record.name,
        pattern: data.record.pattern,
        segments: data.record.segments,
        page: data.record.page,
        notFound: !!data.record.notFound,
      });
      const layoutImports = data.record.layouts
        .map((layout: any, index: any) => `import Layout${index} from ${JSON.stringify(layout)};`)
        .join('\n');
      const layoutList = data.record.layouts.map((layout: any, index: any) => `Layout${index}`).join(',');
      entryCode = `import Screen from ${JSON.stringify(data.record.file)};\n${layoutImports}\nimport 'react-native-weapp:router-manifest';\nimport { createRoutePage } from ${JSON.stringify(routerPageRuntime)};\nPage(createRoutePage({ route: ${record}, layouts: [${layoutList}], Screen, share: ${JSON.stringify(share)}${extraPageOpts} }));\n`;
    } else {
      entryCode = `import Screen from ${JSON.stringify(resolve(cwd, entry))};\nimport { createPage } from ${JSON.stringify(pageRuntime)};\nPage(createPage(Screen, { share: ${JSON.stringify(share)}${extraPageOpts} }));\n`;
    }
    const pageCacheConfig =
      initialRenderingCache && experimental?.renderer !== 'skyline' ? { initialRenderingCache } : {};
    await Promise.all([
      writeFile(entryFile, entryCode),
      writeFile(`${page}.wxml`, template),
      json(`${page}.json`, {
        usingComponents: { 'rn-segment': segmentUsingPath, ...usingComponents },
        ...pageCacheConfig,
      }),
    ]);
    entryFiles[outRoute] = entryFile;
  }

  const constants = {
    ...(await environmentDefines(cwd, env)),
    ...expoDefines,
    ...Object.fromEntries(
      Object.entries(define ?? {}).map(([key, value]: any) => [key, JSON.stringify(value) ?? 'undefined']),
    ),
    __RN_WEAPP_UNIT__: JSON.stringify(unit),
    __RN_WEAPP_RPX_RATIO__: JSON.stringify(rpxRatio),
    __RN_WEAPP_METRICS__: renderOptimization.metrics === true ? 'true' : 'false',
    __RN_WEAPP_KEYED_CHILDREN__: renderOptimization.keyedChildren === true ? 'true' : 'false',
    __RN_WEAPP_EXPERIMENTAL_SKYLINE__: experimental?.renderer === 'skyline' ? 'true' : 'false',
    __RN_WEAPP_CUSTOM_HOSTS__: JSON.stringify(customHostManifest),
  };
  const shapes = new Map();
  const islandStats: Record<string, any> = {};
  const staticIslandsPlugin = renderOptimization.staticIslands
    ? createStaticIslandsPlugin({ cwd, helperPath: staticIslandsRuntime, shapes, excludePaths, stats: islandStats })
    : undefined;
  const reactCompilerPlugin = reactCompiler ? createReactCompilerPlugin({ cwd, excludePaths }) : undefined;
  const inputOptions = bundleConfig({
    cwd,
    input: entryFiles,
    project: targetDir,
    platform: 'neutral',
    assetPrefix: `${urlPrefix}assets/`,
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
  });
  const chunkFileNames = subpackageDirs?.length
    ? (chunkInfo: any) => {
        const ids = (chunkInfo.moduleIds ?? []).filter((id: string) => !id.startsWith('\0'));
        if (ids.length) {
          for (const [subRoot, dirs] of subpackageDirs) {
            if (ids.every((id: string) => dirs.some((dir: string) => id.startsWith(dir)))) {
              return `${subRoot}/chunks/[name]-[hash].js`;
            }
          }
        }
        return 'chunks/[name]-[hash].js';
      }
    : 'chunks/[name]-[hash].js';
  const outputOptions = {
    dir: targetDir,
    entryFileNames: '[name].js',
    chunkFileNames,
    format: 'cjs',
    minify: true,
  };
  return { inputOptions, outputOptions, shapes, islandStats, staticIslandsPlugin };
}

export async function prepareProject(options: any) {
  const {
    project,
    cwd,
    pages,
    subpackages = [],
    preloadRule,
    hosts: configuredHosts,
    nativeComponents = [],
    plugins,
    projectName,
    appid,
    window,
    requiredPrivateInfos,
    permission,
    tabBar,
    renderOptimization,
    experimental = {},
    manifest,
  } = options;
  const normalSubpackages = subpackages.filter((sub: any) => !sub.independent);
  const independentSubpackages = subpackages.filter((sub: any) => sub.independent);
  const mainAndNormalPages: any[] = [
    ...pages.map(([route, entry]: any) => [route, entry, route]),
    ...normalSubpackages.flatMap((sub: any) =>
      Object.entries(sub.pages).map(([rel, entry]: any) => [`${sub.root}/${rel}`, entry, `${sub.root}/${rel}`]),
    ),
  ];
  const mainDirs = pages.map(([, entry]: any) => `${dirname(resolve(cwd, entry))}/`);
  const allSubDirs = normalSubpackages.map((sub: any) => [
    sub.root,
    [...new Set(Object.values(sub.pages).map((entry: any) => `${dirname(resolve(cwd, entry))}/`))],
  ]);
  const subpackageDirs = allSubDirs.map(([root, dirs]: any, idx: number) => [
    root,
    dirs.filter(
      (dir: string) =>
        !mainDirs.some((mainDir: string) => mainDir.startsWith(dir) || dir === mainDir) &&
        !allSubDirs.some(
          ([, otherDirs]: any, otherIdx: number) =>
            otherIdx !== idx && otherDirs.some((otherDir: string) => otherDir.startsWith(dir) || dir === otherDir),
        ),
    ),
  ]);
  const mainTarget = await prepareBundleTarget({
    ...options,
    targetDir: project,
    stagingPrefix: 'main',
    urlPrefix: '/',
    pages: mainAndNormalPages,
    subpackageDirs,
  });
  const independentTargets = await Promise.all(
    independentSubpackages.map(async (sub: any, index: number) => {
      const target = await prepareBundleTarget({
        ...options,
        targetDir: join(project, sub.root),
        stagingPrefix: `ind-${index}`,
        urlPrefix: `/${sub.root}/`,
        pages: Object.entries(sub.pages).map(([rel, entry]: any) => [`${sub.root}/${rel}`, entry, rel]),
      });
      return { sub, target };
    }),
  );

  const explicitHosts = Array.isArray(configuredHosts) ? new Set(['view', 'text', ...configuredHosts]) : undefined;
  const finalize = async (
    referencedShapes: Set<any>,
    detectedHosts?: Set<string>,
    independentMeta: Array<{ shapes: Set<any>; hosts?: Set<string> }> = [],
  ) => {
    const allowedHosts = explicitHosts ?? (configuredHosts === 'auto' ? detectedHosts : undefined);
    if (configuredHosts === 'auto' && detectedHosts) {
      const optionalTags = hostTags.filter((tag) => tag !== 'view' && tag !== 'text');
      const kept = optionalTags.filter((tag) => detectedHosts.has(tag));
      const pruned = optionalTags.filter((tag) => !detectedHosts.has(tag));
      console.warn(
        `[react-native-weapp] hosts: auto retained [${kept.join(', ')}], pruned [${pruned.join(', ')}] (dynamic <WeappNative type={...}> must list hosts explicitly).`,
      );
    }
    const usedShapes = mainTarget.staticIslandsPlugin
      ? [...mainTarget.shapes.values()]
          .filter((shape: any) => referencedShapes.has(shape.id))
          .sort((a: any, b: any) => a.id.localeCompare(b.id))
      : [];
    if (mainTarget.staticIslandsPlugin) {
      const absentShapes = mainTarget.shapes.size - usedShapes.length;
      console.warn(
        `[react-native-weapp] Static islands: ${mainTarget.islandStats.candidates ?? 0} candidates, ${mainTarget.shapes.size} templates, ${mainTarget.islandStats.unsupported ?? 0} skipped (unsupported structure or attributes), ${mainTarget.islandStats.directEvalFiles ?? 0} files skipped (direct eval), ${mainTarget.islandStats.customJsxFiles ?? 0} files skipped (custom JSX), ${absentShapes} templates absent from emitted JS literals (pruned).`,
      );
    }

    const appSubpackages = subpackages.map((sub: any) => ({
      root: sub.root,
      ...(sub.name ? { name: sub.name } : {}),
      pages: Object.keys(sub.pages),
      ...(sub.independent ? { independent: true } : {}),
    }));

    const componentFramework =
      experimental?.componentFramework ?? (experimental?.renderer === 'skyline' ? 'glass-easel' : undefined);
    const experimentalAppJson = {
      ...(componentFramework ? { componentFramework } : {}),
      ...(experimental?.renderer ? { renderer: experimental.renderer } : {}),
      ...(experimental?.renderer === 'skyline'
        ? { rendererOptions: experimental.rendererOptions ?? { skyline: { defaultDisplayBlock: true } } }
        : experimental?.rendererOptions
          ? { rendererOptions: experimental.rendererOptions }
          : {}),
    };

    await Promise.all([
      writeFile(join(project, 'templates/anim.wxs'), animWxsSource()),
      writeFile(
        join(project, 'templates/node.wxml'),
        templatesSource(
          usedShapes,
          renderOptimization.keyedChildren === true,
          allowedHosts,
          '/templates/anim.wxs',
          nativeComponents,
        ),
      ),
      writeFile(join(project, 'app.js'), appScript(manifest?.tabBarHidden)),
      writeFile(join(project, 'app.wxss'), appWxss(window?.backgroundColor, allowedHosts)),
      json(join(project, 'app.json'), {
        pages: pages.map(([route]: any) => route),
        ...(appSubpackages.length ? { subpackages: appSubpackages } : {}),
        ...(preloadRule ? { preloadRule } : {}),
        ...(plugins ? { plugins } : {}),
        window,
        lazyCodeLoading: 'requiredComponents',
        ...experimentalAppJson,
        ...(tabBar ? { tabBar } : {}),
        ...(requiredPrivateInfos !== undefined ? { requiredPrivateInfos } : {}),
        ...(permission !== undefined ? { permission } : {}),
      }),
      json(join(project, 'project.config.json'), { appid, projectname: projectName, compileType: 'miniprogram' }),
      writeFile(join(project, generatedMarker), ''),
      ...independentTargets.map(async ({ sub, target }, idx) => {
        const meta = independentMeta[idx] ?? { shapes: new Set(), hosts: undefined };
        const subHosts = explicitHosts ?? (configuredHosts === 'auto' ? meta.hosts : undefined);
        const subShapes = target.staticIslandsPlugin
          ? [...target.shapes.values()]
              .filter((shape: any) => meta.shapes.has(shape.id))
              .sort((a: any, b: any) => a.id.localeCompare(b.id))
          : [];
        await Promise.all([
          writeFile(join(project, sub.root, 'templates/anim.wxs'), animWxsSource()),
          writeFile(
            join(project, sub.root, 'templates/node.wxml'),
            templatesSource(
              subShapes,
              renderOptimization.keyedChildren === true,
              subHosts,
              `/${sub.root}/templates/anim.wxs`,
              nativeComponents,
            ),
          ),
          writeFile(join(project, sub.root, 'app.wxss'), appWxss(window?.backgroundColor, subHosts)),
        ]);
      }),
    ]);
  };
  return {
    inputOptions: mainTarget.inputOptions,
    outputOptions: mainTarget.outputOptions,
    staticIslandsPlugin: mainTarget.staticIslandsPlugin,
    configuredHosts,
    independentTargets,
    finalize,
  };
}

export async function writeProject(options: any) {
  const { inputOptions, outputOptions, finalize, staticIslandsPlugin, configuredHosts, independentTargets } =
    await prepareProject(options);
  const bundle = await rolldown(inputOptions);
  let referencedShapes = new Set<any>();
  let detectedHosts: Set<string> | undefined;
  await writeBundle(bundle, outputOptions, (result: any) => {
    if (staticIslandsPlugin) referencedShapes = collectReferencedShapes(result.output);
    if (configuredHosts === 'auto') detectedHosts = collectReferencedHosts(result.output);
  });
  const independentMeta: Array<{ shapes: Set<any>; hosts?: Set<string> }> = [];
  for (const { target } of independentTargets) {
    const subBundle = await rolldown(target.inputOptions);
    let subShapes = new Set<any>();
    let subHosts: Set<string> | undefined;
    await writeBundle(subBundle, target.outputOptions, (result: any) => {
      if (target.staticIslandsPlugin) subShapes = collectReferencedShapes(result.output);
      if (configuredHosts === 'auto') subHosts = collectReferencedHosts(result.output);
    });
    independentMeta.push({ shapes: subShapes, hosts: subHosts });
  }
  await finalize(referencedShapes, detectedHosts, independentMeta);
}

export function watchProject(
  prepared: Awaited<ReturnType<typeof prepareProject>>,
  onReady: (info: { referencedShapes: Set<any> }) => Promise<void>,
  onError: (error: any) => void,
) {
  let latestShapes = new Set<any>();
  let latestHosts: Set<string> | undefined;
  const watcher = watch({
    ...prepared.inputOptions,
    output: prepared.outputOptions,
    plugins: [
      ...(prepared.inputOptions.plugins ?? []),
      ...(prepared.staticIslandsPlugin || prepared.configuredHosts === 'auto'
        ? [
            {
              name: 'react-native-weapp-watch-inspect',
              generateBundle(_options: any, bundle: any) {
                const chunks = Object.values(bundle);
                if (prepared.staticIslandsPlugin) latestShapes = collectReferencedShapes(chunks);
                if (prepared.configuredHosts === 'auto') latestHosts = collectReferencedHosts(chunks);
              },
            },
          ]
        : []),
    ],
  });
  let queue = Promise.resolve();
  watcher.on('event', (event: any) => {
    if (event.code === 'BUNDLE_END') {
      const shapesSnapshot = latestShapes;
      const hostsSnapshot = latestHosts;
      queue = queue
        .then(async () => {
          await event.result?.close?.();
          const independentMeta: Array<{ shapes: Set<any>; hosts?: Set<string> }> = [];
          for (const { target } of prepared.independentTargets) {
            const subBundle = await rolldown(target.inputOptions);
            let subShapes = new Set<any>();
            let subHosts: Set<string> | undefined;
            await writeBundle(subBundle, target.outputOptions, (result: any) => {
              if (target.staticIslandsPlugin) subShapes = collectReferencedShapes(result.output);
              if (prepared.configuredHosts === 'auto') subHosts = collectReferencedHosts(result.output);
            });
            independentMeta.push({ shapes: subShapes, hosts: subHosts });
          }
          await prepared.finalize(shapesSnapshot, hostsSnapshot, independentMeta);
          await onReady({ referencedShapes: shapesSnapshot });
        })
        .catch(onError);
    } else if (event.code === 'ERROR') {
      onError(event.error);
    }
  });
  return {
    async close() {
      await watcher.close();
      await queue;
    },
  };
}
