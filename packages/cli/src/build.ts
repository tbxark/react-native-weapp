import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { defaultExcludes, shimMap } from '@react-native-weapp/shims/shims/index';
import { scanAppDir } from './router/scan.js';
import { loadExpoDefines } from './build/constants.js';
import { fixedAliases, shimLimitations, validateCompilerRuntime } from './build/module-policy.js';
import { installOutputs, json } from './build/output.js';
import { writeProject } from './build/project.js';
import { writeWebProject } from './build/web.js';

const namePattern = /^[\w-]+$/;
const pagePattern = /^pages\/[\w-]+(?:\/[\w-]+)+$/;

export async function buildWeapp(config: any, cwd: any) {
  const {
    pages: pageEntries,
    outDir = 'dist-weapp',
    projectName = 'react-native-weapp',
    appid = 'touristappid',
    window = {},
    requiredPrivateInfos,
    permission,
    share = {},
    web,
    unit = 'px',
    rpxRatio = 2,
    alias = {},
    exclude = [],
    define = {},
    env = true,
    shims = true,
    expoConfig,
    router,
    optimizeImages,
    reactCompiler = false,
    renderOptimization = {},
  } = config;
  const pages = Object.entries(pageEntries ?? {});
  if (pages.some(([route, entry]: any) => !pagePattern.test(route) || typeof entry !== 'string' || !entry)) {
    throw new Error('Pages must map WeChat page paths like "pages/index/index" to entry files.');
  }
  if (!pages.length && !router) {
    throw new Error('Configure at least one page as { "pages/index/index": "./src/App.tsx" }.');
  }
  if (
    router != null &&
    (typeof router !== 'object' || Array.isArray(router) || typeof router.appDir !== 'string' || !router.appDir)
  ) {
    throw new Error('router must be an object with an appDir path relative to the configuration file.');
  }
  if (router?.tabBar != null && (typeof router.tabBar !== 'object' || !Array.isArray(router.tabBar.list))) {
    throw new Error('router.tabBar must be an object with a list array.');
  }
  if (router?.tabBar?.hidden != null && typeof router.tabBar.hidden !== 'boolean') {
    throw new Error('router.tabBar.hidden must be a boolean.');
  }
  if (
    window?.backgroundColor != null &&
    (typeof window.backgroundColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(window.backgroundColor))
  ) {
    throw new Error('window.backgroundColor must be a #rrggbb color.');
  }
  if (
    requiredPrivateInfos !== undefined &&
    (!Array.isArray(requiredPrivateInfos) ||
      requiredPrivateInfos.some((name: any) => typeof name !== 'string' || !name.trim()))
  ) {
    throw new Error('requiredPrivateInfos must be an array of nonempty API names.');
  }
  if (
    permission !== undefined &&
    (!permission ||
      typeof permission !== 'object' ||
      Array.isArray(permission) ||
      Object.values(permission).some(
        (entry: any) =>
          !entry ||
          typeof entry !== 'object' ||
          Array.isArray(entry) ||
          typeof entry.desc !== 'string' ||
          !entry.desc.trim() ||
          [...entry.desc].length > 30,
      ))
  ) {
    throw new Error('permission must map scopes to objects with a nonempty desc of at most 30 characters.');
  }
  if (
    !share ||
    typeof share !== 'object' ||
    Array.isArray(share) ||
    Object.keys(share).some((key) => key !== 'message' && key !== 'timeline') ||
    Object.values(share).some((value) => typeof value !== 'boolean')
  ) {
    throw new Error('share must be an object with optional boolean message and timeline.');
  }
  if (share.timeline && !share.message)
    throw new Error(
      'share.timeline requires share.message because WeChat timeline sharing also requires forwarding to friends.',
    );
  if (typeof outDir !== 'string' || !namePattern.test(outDir)) {
    throw new Error('outDir must be a directory name next to the configuration file.');
  }
  if (unit !== 'px' && unit !== 'rpx') throw new Error('unit must be "px" or "rpx".');
  if (typeof rpxRatio !== 'number' || !Number.isFinite(rpxRatio) || rpxRatio <= 0)
    throw new Error('rpxRatio must be a positive number.');
  if (!alias || typeof alias !== 'object' || Array.isArray(alias)) throw new Error('alias must be an object.');
  for (const [key, value] of Object.entries(alias)) {
    if (fixedAliases.has(key)) throw new Error(`alias cannot override the fixed ${key} mapping.`);
    if (value !== false && typeof value !== 'string')
      throw new Error('alias values must be paths, package specifiers, or false.');
  }
  if (!Array.isArray(exclude) || exclude.some((rule: any) => typeof rule !== 'string' && !(rule instanceof RegExp))) {
    throw new Error('exclude must be an array of strings or RegExp objects.');
  }
  if (typeof reactCompiler !== 'boolean') throw new Error('reactCompiler must be a boolean.');
  if (reactCompiler) validateCompilerRuntime(alias, exclude);
  if (!define || typeof define !== 'object' || Array.isArray(define)) throw new Error('define must be an object.');
  if (
    !renderOptimization ||
    typeof renderOptimization !== 'object' ||
    Array.isArray(renderOptimization) ||
    Object.keys(renderOptimization).some((key: any) => key !== 'staticIslands' && key !== 'metrics') ||
    (renderOptimization.staticIslands !== undefined && typeof renderOptimization.staticIslands !== 'boolean') ||
    (renderOptimization.metrics !== undefined && typeof renderOptimization.metrics !== 'boolean')
  ) {
    throw new Error('renderOptimization must be an object with optional boolean staticIslands and metrics.');
  }
  if (shims !== true && shims !== false && (typeof shims !== 'object' || Array.isArray(shims) || !shims))
    throw new Error('shims must be true, false, or an object of per-package booleans.');
  if (
    optimizeImages != null &&
    optimizeImages !== true &&
    (typeof optimizeImages !== 'object' || Array.isArray(optimizeImages))
  )
    throw new Error(
      'optimizeImages must be true or an object with optional quality (1-100) and format ("keep" or "webp").',
    );
  if (optimizeImages && typeof optimizeImages === 'object') {
    if (
      optimizeImages.quality != null &&
      (typeof optimizeImages.quality !== 'number' || optimizeImages.quality < 1 || optimizeImages.quality > 100)
    )
      throw new Error('optimizeImages.quality must be between 1 and 100.');
    if (optimizeImages.format != null && optimizeImages.format !== 'keep' && optimizeImages.format !== 'webp')
      throw new Error('optimizeImages.format must be "keep" or "webp".');
  }
  const webOptions = web === true ? {} : web;
  const webOutDir = webOptions?.outDir ?? 'dist-web';
  if (web && (typeof webOptions !== 'object' || typeof webOutDir !== 'string' || !namePattern.test(webOutDir))) {
    throw new Error('web.outDir must be a directory name next to the configuration file.');
  }

  const output = resolve(cwd, outDir);
  const webOutput = web ? resolve(cwd, webOutDir) : undefined;
  if (webOutput && webOutDir.toLowerCase() === outDir.toLowerCase()) {
    throw new Error('web.outDir must be different from outDir, otherwise one build would overwrite the other.');
  }
  const staging = await mkdtemp(join(cwd, '.react-native-weapp-'));
  let keepStaging = false;
  try {
    const shimAliases: Record<string, any> = {};
    if (shims) {
      for (const [specifier, file] of Object.entries(shimMap)) {
        if (shims === true || shims[specifier] !== false) shimAliases[specifier] = file;
      }
    }
    const mergedExclude = [...defaultExcludes, ...exclude];
    const expoDefines = await loadExpoDefines(expoConfig, cwd, window);
    const unknownDeep = new Set<any>();
    const missingExports = new Map<string, Set<string>>();
    const usedShims = new Set<any>();
    const stubbedModules = new Set<any>();
    let mergedPages = pages;
    let routeData: any;
    let manifest: any;
    let tabBarConfig: any;
    const pendingTabIcons: any[] = [];
    if (router) {
      const scanned = await scanAppDir(resolve(cwd, router.appDir), { initialRoute: router.initialRoute ?? '/' });
      manifest = scanned.manifest;
      routeData = new Map();
      const routerPages: any[] = [];
      for (const record of scanned.routes) {
        routerPages.push([record.page, record.file]);
        routeData.set(record.page, { record });
      }
      if (!routerPages.length) throw new Error(`No routes found in ${router.appDir}.`);
      for (const [route] of pages) {
        if (routeData.has(route)) throw new Error(`Configured page ${route} conflicts with a scanned router page.`);
      }
      mergedPages = [...routerPages, ...pages];
      if (router.tabBar) {
        const tabIcons: any[] = [];
        const list = router.tabBar.list.map((item: any, index: any) => {
          const target = scanned.routes.find((route: any) => route.pattern === item.route);
          if (!target) throw new Error(`router.tabBar route ${item.route} does not match any scanned route.`);
          const entry: any = { text: item.text ?? target.name };
          for (const key of ['iconPath', 'selectedIconPath']) {
            if (!item[key]) continue;
            const source = resolve(cwd, item[key]);
            const filename = `tab-${index}-${basename(item[key]).replace(/[^\w.-]/g, '-')}`;
            tabIcons.push([source, filename]);
            entry[key] = `assets/tabbar/${filename}`;
          }
          entry.pagePath = target.page;
          return entry;
        });
        pendingTabIcons.push(...tabIcons);
        manifest.tabs = list.map((item: any) => item.pagePath);
        manifest.tabBarHidden = router.tabBar.hidden === true;
        tabBarConfig = {
          ...(router.tabBar.color ? { color: router.tabBar.color } : {}),
          ...(router.tabBar.selectedColor ? { selectedColor: router.tabBar.selectedColor } : {}),
          ...(router.tabBar.backgroundColor ? { backgroundColor: router.tabBar.backgroundColor } : {}),
          ...(router.tabBar.borderStyle ? { borderStyle: router.tabBar.borderStyle } : {}),
          list,
        };
      }
    }
    const options = {
      alias,
      exclude: mergedExclude,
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
      optimizeImages: optimizeImages === true ? {} : optimizeImages,
      reactCompiler,
      renderOptimization,
      excludePaths: [staging, output, ...(webOutput ? [webOutput] : [])],
    };
    await writeProject({
      project: join(staging, 'project'),
      staging,
      cwd,
      pages: mergedPages,
      projectName,
      appid,
      window,
      requiredPrivateInfos,
      permission,
      share,
      unit,
      rpxRatio,
      tabBar: tabBarConfig,
      ...options,
    });
    if (pendingTabIcons.length) {
      await mkdir(join(staging, 'project', 'assets', 'tabbar'), { recursive: true });
      for (const [source, filename] of pendingTabIcons) {
        await writeFile(join(staging, 'project', 'assets', 'tabbar', filename), await readFile(source));
      }
    }
    if (web)
      await writeWebProject({
        project: join(staging, 'web'),
        staging,
        cwd,
        pages: mergedPages,
        title: webOptions.title ?? projectName,
        ...options,
      });
    if (usedShims.size) {
      console.warn(
        `[react-native-weapp] Compatibility shims resolved: ${[...usedShims].sort().join(', ')}. These may differ from native implementations; see the shim compatibility documentation.`,
      );
      for (const name of [...usedShims].sort()) {
        if (shimLimitations[name]) console.warn(`[react-native-weapp] ${name}: ${shimLimitations[name]}.`);
      }
    }
    if (stubbedModules.size)
      console.warn(
        `[react-native-weapp] Excluded modules resolved as stubs: ${[...stubbedModules].sort().join(', ')}. Calling them will throw; configure an alias if needed.`,
      );
    const gaps = [...missingExports]
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([module, names]) => [...names].sort().map((name) => ({ module, name })));
    const nativeGaps = gaps.filter((gap) => gap.module === 'react-native');
    if (nativeGaps.length)
      console.warn(
        `[react-native-weapp] React Native exports used but not provided: ${nativeGaps.map((gap) => gap.name).join(', ')}`,
      );
    const shimGaps = gaps.filter((gap) => gap.module !== 'react-native');
    if (shimGaps.length)
      console.warn(
        `[react-native-weapp] Compatibility exports used but not provided: ${shimGaps.map((gap) => `${gap.module}.${gap.name}`).join(', ')}`,
      );
    const targets = [['project', output]];
    if (webOutput) targets.push(['web', webOutput]);
    const report = {
      version: 1,
      shims: [...usedShims].sort(),
      excludedModules: [...stubbedModules].sort(),
      missingExports: gaps,
    };
    await Promise.all(
      targets.map(([directory]) => json(join(staging, directory, 'compatibility-report.json'), report)),
    );
    await installOutputs(staging, targets);
    return output;
  } catch (error: any) {
    if (error.keepStaging) keepStaging = true;
    throw error;
  } finally {
    if (!keepStaging) await rm(staging, { recursive: true, force: true });
  }
}
