import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { rolldown } from 'rolldown';
import { bundleConfig, writeBundle } from './bundle.js';
import { createReactCompilerPlugin } from './react-compiler.js';
import { environmentDefines } from './constants.js';
import { generatedMarker } from './output.js';
import { routerPageRuntime, webRuntime } from './paths.js';

function escapeHtml(value: any) {
  return String(value).replace(
    /[&<>"]/g,
    (char: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[char],
  );
}

export async function writeWebProject({
  project,
  staging,
  cwd,
  pages,
  title,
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
  reactCompiler,
  excludePaths,
}: any) {
  await mkdir(project);
  const entryFile = join(staging, 'web-entry.js');
  const parts = pages.map(([route, entry]: any, index: any) => {
    const data = routeData?.get(route);
    if (!data)
      return { route, code: `import Page${index} from ${JSON.stringify(resolve(cwd, entry))};`, name: `Page${index}` };
    const record = JSON.stringify({
      name: data.record.name,
      pattern: data.record.pattern,
      segments: data.record.segments,
      page: data.record.page,
      notFound: !!data.record.notFound,
    });
    const layoutImports = data.record.layouts
      .map((layout: any, layoutIndex: any) => `import L${index}x${layoutIndex} from ${JSON.stringify(layout)};`)
      .join('\n');
    const layoutList = data.record.layouts.map((layout: any, layoutIndex: any) => `L${index}x${layoutIndex}`).join(',');
    return {
      route,
      code: `import Screen${index} from ${JSON.stringify(data.record.file)};\n${layoutImports}\nimport { createRouteScreen as createRouteScreen${index} } from ${JSON.stringify(routerPageRuntime)};\nconst Page${index} = createRouteScreen${index}({ route: ${record}, layouts: [${layoutList}], Screen: Screen${index} });`,
      name: `Page${index}`,
    };
  });
  const imports = parts.map((item: any) => item.code).join('\n');
  const routeMap = parts.map((item: any) => `${JSON.stringify(item.route)}: ${item.name}`).join(',');
  await writeFile(
    entryFile,
    `${imports}\nimport 'react-native-weapp:router-manifest';\nimport { start } from ${JSON.stringify(webRuntime)};\nstart({${routeMap}}, ${JSON.stringify(pages[0][0])});\n`,
  );
  const constants = {
    ...(await environmentDefines(cwd, env)),
    ...expoDefines,
    ...Object.fromEntries(
      Object.entries(define ?? {}).map(([key, value]: any) => [key, JSON.stringify(value) ?? 'undefined']),
    ),
    __RN_WEAPP_UNIT__: '"px"',
    __RN_WEAPP_RPX_RATIO__: '2',
    __RN_WEAPP_METRICS__: 'false',
    __RN_WEAPP_KEYED_CHILDREN__: 'false',
  };
  const reactCompilerPlugin = reactCompiler ? createReactCompilerPlugin({ cwd, excludePaths }) : undefined;
  const bundle = await rolldown(
    bundleConfig({
      cwd,
      input: { app: entryFile },
      project,
      platform: 'browser',
      assetPrefix: 'assets/',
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
      reactCompilerPlugin,
    }),
  );
  await writeBundle(bundle, {
    dir: project,
    entryFileNames: '[name].js',
    format: 'iife',
    minify: true,
    codeSplitting: false,
  });
  await Promise.all([
    writeFile(
      join(project, 'index.html'),
      `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${escapeHtml(title)}</title><div id="root"></div><script src="app.js"></script>\n`,
    ),
    writeFile(join(project, generatedMarker), ''),
  ]);
}
