import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { rolldown } from 'rolldown';
import { hosts } from '@react-native-weapp/host-spec';
import { entrySource, segmentEntrySource, templatesSource } from './template.js';
import { createStaticIslandsPlugin } from './static-islands-compiler.js';
import { createReactCompilerPlugin } from './react-compiler.js';
import { bundleConfig, writeBundle } from './bundle.js';
import { environmentDefines } from './constants.js';
import { generatedMarker, json } from './output.js';
import { pageRuntime, segmentRuntime, routerPageRuntime, staticIslandsRuntime } from './paths.js';

const hostTags = Object.keys(hosts);

function appWxss(backgroundColor: any) {
  return [
    `page { height: 100%; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: 14px; color: #000;${backgroundColor ? ` background-color: ${backgroundColor};` : ''} }`,
    ...hostTags.map((tag: any) => `${tag} { box-sizing: border-box; }`),
    'input, textarea, button { font-family: inherit; font-size: inherit; }',
    '.rnw-root { height: 100%; display: flex; flex-direction: column; position: relative; overflow: hidden; box-sizing: border-box; }',
    ...hostTags.map((tag: any) => `.rnw-pe-none ${tag} { pointer-events: none !important; }`),
    ...hostTags.map((tag: any) => `.rnw-box-none ${tag} { pointer-events: auto; }`),
    ...hostTags.map((tag: any) => `.rnw-box-only ${tag} { pointer-events: none !important; }`),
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

export async function writeProject({
  project,
  staging,
  cwd,
  pages,
  projectName,
  appid,
  window,
  requiredPrivateInfos,
  permission,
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
  tabBar,
  optimizeImages,
  reactCompiler,
  renderOptimization,
  excludePaths,
}: any) {
  await mkdir(project);
  const entryFiles: Record<string, any> = {};
  const template = entrySource();
  const segmentTemplate = segmentEntrySource();
  const segmentEntry = join(staging, 'segment-entry.js');
  const segmentComponent = join(project, 'components/rn-segment/index');
  await mkdir(dirname(segmentComponent), { recursive: true });
  await mkdir(join(project, 'templates'), { recursive: true });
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
      usingComponents: { 'rn-segment': '/components/rn-segment/index' },
    }),
  ]);
  entryFiles['components/rn-segment/index'] = segmentEntry;
  for (const [route, entry] of pages) {
    const entryFile = join(staging, `entry-${Object.keys(entryFiles).length}.js`);
    const page = join(project, route);
    await mkdir(dirname(page), { recursive: true });
    let entryCode: any;
    const data = routeData?.get(route);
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
      entryCode = `import Screen from ${JSON.stringify(data.record.file)};\n${layoutImports}\nimport 'react-native-weapp:router-manifest';\nimport { createRoutePage } from ${JSON.stringify(routerPageRuntime)};\nPage(createRoutePage({ route: ${record}, layouts: [${layoutList}], Screen, share: ${JSON.stringify(share)} }));\n`;
    } else {
      entryCode = `import Screen from ${JSON.stringify(resolve(cwd, entry))};\nimport { createPage } from ${JSON.stringify(pageRuntime)};\nPage(createPage(Screen, { share: ${JSON.stringify(share)} }));\n`;
    }
    await Promise.all([
      writeFile(entryFile, entryCode),
      writeFile(`${page}.wxml`, template),
      json(`${page}.json`, { usingComponents: { 'rn-segment': '/components/rn-segment/index' } }),
    ]);
    entryFiles[route] = entryFile;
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
  };
  const shapes = new Map();
  const islandStats: Record<string, any> = {};
  const staticIslandsPlugin = renderOptimization.staticIslands
    ? createStaticIslandsPlugin({ cwd, helperPath: staticIslandsRuntime, shapes, excludePaths, stats: islandStats })
    : undefined;
  const reactCompilerPlugin = reactCompiler ? createReactCompilerPlugin({ cwd, excludePaths }) : undefined;
  const bundle = await rolldown(
    bundleConfig({
      cwd,
      input: entryFiles,
      project,
      platform: 'neutral',
      assetPrefix: '/assets/',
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
    }),
  );
  const referencedShapes = new Set<any>();
  await writeBundle(
    bundle,
    {
      dir: project,
      entryFileNames: '[name].js',
      chunkFileNames: 'chunks/[name]-[hash].js',
      format: 'cjs',
      minify: true,
    },
    staticIslandsPlugin &&
      ((result: any) => {
        for (const chunk of result.output) {
          if (chunk.type === 'chunk')
            for (const match of chunk.code.matchAll(/s[0-9a-f]{16}/g)) referencedShapes.add(match[0]);
        }
      }),
  );
  if (staticIslandsPlugin) {
    const absentShapes = [...shapes.keys()].filter((id: any) => !referencedShapes.has(id)).length;
    console.warn(
      `[react-native-weapp] Static islands: ${islandStats.candidates ?? 0} candidates, ${shapes.size} templates, ${islandStats.unsupported ?? 0} skipped (unsupported structure or attributes), ${islandStats.directEvalFiles ?? 0} files skipped (direct eval), ${islandStats.customJsxFiles ?? 0} files skipped (custom JSX), ${absentShapes} templates absent from emitted JS literals (estimate; retained).`,
    );
  }

  await Promise.all([
    writeFile(
      join(project, 'templates/node.wxml'),
      templatesSource(
        [...shapes.values()].sort((a: any, b: any) => a.id.localeCompare(b.id)),
        renderOptimization.keyedChildren === true,
      ),
    ),
    writeFile(join(project, 'app.js'), appScript(manifest?.tabBarHidden)),
    writeFile(join(project, 'app.wxss'), appWxss(window?.backgroundColor)),
    json(join(project, 'app.json'), {
      pages: pages.map(([route]: any) => route),
      window,
      ...(tabBar ? { tabBar } : {}),
      ...(requiredPrivateInfos !== undefined ? { requiredPrivateInfos } : {}),
      ...(permission !== undefined ? { permission } : {}),
    }),
    json(join(project, 'project.config.json'), { appid, projectname: projectName, compileType: 'miniprogram' }),
    writeFile(join(project, generatedMarker), ''),
  ]);
}
