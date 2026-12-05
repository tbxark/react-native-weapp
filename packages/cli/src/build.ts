import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { hosts as knownHosts } from '@react-native-weapp/host-spec';
import { defaultExcludes, shimMap } from '@react-native-weapp/shims/shims/index';
import { scanAppDir } from './router/scan.js';
import { loadExpoDefines } from './build/constants.js';
import { fixedAliases, shimLimitations, validateCompilerRuntime } from './build/module-policy.js';
import { generatedMarker, installOutputs, json, syncOutputs } from './build/output.js';
import { prepareProject, watchProject, writeProject } from './build/project.js';
import { prepareWebProject, watchWebProject, writeWebProject } from './build/web.js';

const namePattern = /^[\w-]+$/;
const pagePattern = /^pages\/[\w-]+(?:\/[\w-]+)+$/;

const subpackageRootPattern = /^[\w-]+(?:\/[\w-]+)*$/;
const reservedSubpackageRoots = new Set(['pages', 'assets', 'chunks', 'templates', 'components']);

async function prepareBuild(config: any, cwd: any) {
  const {
    pages: pageEntries,
    subpackages: rawSubpackages = [],
    preloadRule,
    hosts,
    fonts,
    flowPackages,
    nativeComponents: rawNativeComponents,
    plugins,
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
    initialRenderingCache,
    renderOptimization = {},
    experimental = {},
  } = config;
  if (initialRenderingCache != null && initialRenderingCache !== 'static' && initialRenderingCache !== 'dynamic') {
    throw new Error(`Invalid initialRenderingCache: ${String(initialRenderingCache)}.`);
  }
  if (experimental != null && (typeof experimental !== 'object' || Array.isArray(experimental))) {
    throw new Error('experimental must be an object.');
  }
  if (
    experimental.componentFramework != null &&
    experimental.componentFramework !== 'exparser' &&
    experimental.componentFramework !== 'glass-easel'
  ) {
    throw new Error(`Invalid experimental.componentFramework: ${String(experimental.componentFramework)}.`);
  }
  if (experimental.renderer != null && experimental.renderer !== 'webview' && experimental.renderer !== 'skyline') {
    throw new Error(`Invalid experimental.renderer: ${String(experimental.renderer)}.`);
  }
  const pages = Object.entries(pageEntries ?? {});
  if (pages.some(([route, entry]: any) => !pagePattern.test(route) || typeof entry !== 'string' || !entry)) {
    throw new Error('Pages must map WeChat page paths like "pages/index/index" to entry files.');
  }
  if (!Array.isArray(rawSubpackages)) {
    throw new Error('subpackages must be an array of subpackage definitions.');
  }
  const subpackages: Array<{ root: string; name?: string; pages: Record<string, string>; independent?: boolean }> = [];
  const subpackageRoutes = new Set<string>();
  const subpackageIdentifiers = new Set<string>();
  const seenRoots = new Set<string>();
  for (const sub of rawSubpackages) {
    if (!sub || typeof sub !== 'object' || Array.isArray(sub)) {
      throw new Error('Each subpackage must be an object with root and pages.');
    }
    if (typeof sub.root !== 'string' || !subpackageRootPattern.test(sub.root)) {
      throw new Error(`Invalid subpackage root: ${String(sub.root)}.`);
    }
    const topDir = sub.root.split('/')[0];
    if (reservedSubpackageRoots.has(topDir)) {
      throw new Error(`subpackage root cannot start with reserved directory "${topDir}".`);
    }
    if (seenRoots.has(sub.root)) throw new Error(`Duplicate subpackage root: ${sub.root}.`);
    seenRoots.add(sub.root);
    subpackageIdentifiers.add(sub.root);
    if (sub.name != null) {
      if (typeof sub.name !== 'string' || !sub.name.trim())
        throw new Error('subpackage name must be a nonempty string.');
      subpackageIdentifiers.add(sub.name);
    }
    if (sub.independent != null && typeof sub.independent !== 'boolean') {
      throw new Error('subpackage independent must be a boolean.');
    }
    const entries = Object.entries(sub.pages ?? {});
    if (!entries.length) throw new Error(`subpackage ${sub.root} must declare at least one page.`);
    const normalizedPages: Record<string, string> = {};
    for (const [rawRoute, entry] of entries) {
      if (typeof entry !== 'string' || !entry) {
        throw new Error(`subpackage ${sub.root} page ${rawRoute} must map to an entry file.`);
      }
      const rel = rawRoute.startsWith(`${sub.root}/`) ? rawRoute.slice(sub.root.length + 1) : rawRoute;
      if (!rel || rel.startsWith('/') || rel.includes('..') || !/^[\w-]+(?:\/[\w-]+)*$/.test(rel)) {
        throw new Error(`Invalid subpackage page path ${rawRoute} under ${sub.root}.`);
      }
      const fullRoute = `${sub.root}/${rel}`;
      if (subpackageRoutes.has(fullRoute)) throw new Error(`Duplicate subpackage page route: ${fullRoute}.`);
      subpackageRoutes.add(fullRoute);
      normalizedPages[rel] = entry;
    }
    subpackages.push({
      root: sub.root,
      ...(sub.name ? { name: sub.name } : {}),
      pages: normalizedPages,
      ...(sub.independent ? { independent: true } : {}),
    });
  }
  if (!pages.length && !router && !subpackages.length) {
    throw new Error('Configure at least one page as { "pages/index/index": "./src/App.tsx" }.');
  }
  if (hosts !== undefined && hosts !== 'auto') {
    if (!Array.isArray(hosts) || hosts.some((tag: any) => typeof tag !== 'string' || !Object.hasOwn(knownHosts, tag))) {
      throw new Error(`hosts must be "auto" or an array of known host tags (${Object.keys(knownHosts).join(', ')}).`);
    }
  }
  if (fonts !== undefined) {
    if (!fonts || typeof fonts !== 'object' || Array.isArray(fonts)) {
      throw new Error('fonts must be an object.');
    }
    if (fonts.mode !== undefined && fonts.mode !== 'inline' && fonts.mode !== 'remote') {
      throw new Error('fonts.mode must be "inline" or "remote".');
    }
    if (
      fonts.mode === 'remote' &&
      (typeof fonts.publicBaseUrl !== 'string' || !/^https?:\/\/\S+$/i.test(fonts.publicBaseUrl))
    ) {
      throw new Error('fonts.publicBaseUrl must be an http:// or https:// URL when fonts.mode is "remote".');
    }
    if (
      fonts.inlineThresholdBytes !== undefined &&
      (!Number.isInteger(fonts.inlineThresholdBytes) || fonts.inlineThresholdBytes < 0)
    ) {
      throw new Error('fonts.inlineThresholdBytes must be a non-negative integer.');
    }
    if (fonts.outDir !== undefined && (typeof fonts.outDir !== 'string' || !namePattern.test(fonts.outDir))) {
      throw new Error('fonts.outDir must be a directory name next to the configuration file.');
    }
  }
  if (
    flowPackages !== undefined &&
    (!Array.isArray(flowPackages) || flowPackages.some((pkg: any) => typeof pkg !== 'string' || !pkg.trim()))
  ) {
    throw new Error('flowPackages must be an array of nonempty package names.');
  }
  if (plugins !== undefined) {
    if (!plugins || typeof plugins !== 'object' || Array.isArray(plugins)) {
      throw new Error('plugins must be an object mapping plugin aliases to { version, provider }.');
    }
    for (const [aliasName, spec] of Object.entries<any>(plugins)) {
      if (!/^[\w-]+$/.test(aliasName) || !spec || typeof spec !== 'object' || Array.isArray(spec)) {
        throw new Error(`Invalid plugin configuration for "${aliasName}".`);
      }
      if (
        typeof spec.version !== 'string' ||
        !spec.version.trim() ||
        typeof spec.provider !== 'string' ||
        !spec.provider.trim()
      ) {
        throw new Error(`Plugin "${aliasName}" must specify nonempty string version and provider.`);
      }
    }
  }
  const reservedCustomTags = new Set([
    ...Object.keys(knownHosts),
    'rn-segment',
    'block',
    'template',
    'slot',
    'wxs',
    'import',
    'include',
  ]);
  const reservedCustomProps = new Set(['id', 'class', 'style', 'data-node-id', 'data-testid']);
  const nativeComponents: Array<{
    tag: string;
    path: string;
    props?: string[];
    events?: string[];
    localDir?: string;
    entryName?: string;
  }> = [];
  if (rawNativeComponents !== undefined) {
    if (!rawNativeComponents || typeof rawNativeComponents !== 'object' || Array.isArray(rawNativeComponents)) {
      throw new Error('nativeComponents must be an object.');
    }
    const seenTags = new Set<string>();
    for (const [key, spec] of Object.entries<any>(rawNativeComponents)) {
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
        throw new Error(`nativeComponents.${key} must be an object.`);
      }
      const tag = spec.tag ?? key;
      if (typeof tag !== 'string' || !/^[a-z][a-z0-9-]*$/.test(tag) || reservedCustomTags.has(tag)) {
        throw new Error(`Invalid or reserved custom component tag "${String(tag)}".`);
      }
      if (seenTags.has(tag)) throw new Error(`Duplicate custom component tag "${tag}".`);
      seenTags.add(tag);
      if (typeof spec.path !== 'string' || !spec.path.trim()) {
        throw new Error(`nativeComponents.${key}.path must be a nonempty string.`);
      }
      if (spec.props !== undefined) {
        if (
          !Array.isArray(spec.props) ||
          spec.props.some(
            (name: any) =>
              typeof name !== 'string' ||
              !/^[a-zA-Z][\w-]*$/.test(name) ||
              reservedCustomProps.has(name) ||
              name.startsWith('bind') ||
              name.startsWith('catch'),
          )
        ) {
          throw new Error(`nativeComponents.${key}.props contains invalid or reserved attribute names.`);
        }
      }
      if (spec.events !== undefined) {
        if (
          !Array.isArray(spec.events) ||
          spec.events.some((name: any) => typeof name !== 'string' || !/^[a-zA-Z][\w-]*$/.test(name))
        ) {
          throw new Error(`nativeComponents.${key}.events contains invalid event names.`);
        }
      }
      if (spec.path.startsWith('plugin://')) {
        const match = /^plugin:\/\/([\w-]+)\/[\w-]+$/.exec(spec.path);
        if (!match) throw new Error(`Invalid plugin component path "${spec.path}".`);
        if (!plugins || !Object.hasOwn(plugins, match[1])) {
          throw new Error(`Plugin component "${spec.path}" references undeclared plugin "${match[1]}".`);
        }
        nativeComponents.push({ tag, path: spec.path, props: spec.props, events: spec.events });
      } else {
        const resolvedPath = resolve(cwd, spec.path);
        const rel = relative(cwd, resolvedPath);
        if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
          throw new Error(`Local custom component path "${spec.path}" must reside within project root.`);
        }
        const stat = await lstat(resolvedPath).catch(() => null);
        if (!stat) throw new Error(`Local custom component path does not exist: ${spec.path}`);
        const localDir = stat.isDirectory() ? resolvedPath : dirname(resolvedPath);
        const entryName = stat.isDirectory() ? 'index' : basename(resolvedPath).replace(/\.\w+$/, '');
        nativeComponents.push({
          tag,
          path: spec.path,
          props: spec.props,
          events: spec.events,
          localDir,
          entryName,
        });
      }
    }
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
    Object.entries(renderOptimization).some(
      ([key, value]) =>
        !['staticIslands', 'keyedChildren', 'metrics', 'suspendHiddenUpdates'].includes(key) ||
        (value !== undefined && typeof value !== 'boolean'),
    )
  ) {
    throw new Error(
      'renderOptimization must be an object with optional boolean staticIslands, keyedChildren, metrics and suspendHiddenUpdates.',
    );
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
    for (const [route] of pages) {
      if (subpackageRoutes.has(route)) throw new Error(`Main page ${route} conflicts with a subpackage page.`);
    }
    if (preloadRule !== undefined) {
      if (!preloadRule || typeof preloadRule !== 'object' || Array.isArray(preloadRule)) {
        throw new Error('preloadRule must be an object mapping page routes to preload rules.');
      }
      const allKnownRoutes = new Set([...mergedPages.map(([route]: any) => route), ...subpackageRoutes]);
      for (const [route, rule] of Object.entries<any>(preloadRule)) {
        if (!allKnownRoutes.has(route)) throw new Error(`preloadRule route ${route} does not exist.`);
        if (!rule || typeof rule !== 'object' || Array.isArray(rule) || !Array.isArray(rule.packages)) {
          throw new Error(`preloadRule for ${route} must specify a packages array.`);
        }
        if (rule.network !== undefined && rule.network !== 'all' && rule.network !== 'wifi') {
          throw new Error(`preloadRule network for ${route} must be "all" or "wifi".`);
        }
        for (const pkg of rule.packages) {
          if (pkg !== '__APP__' && !subpackageIdentifiers.has(pkg)) {
            throw new Error(`preloadRule for ${route} references unknown package "${pkg}".`);
          }
        }
      }
    }
    if (tabBarConfig) {
      for (const item of tabBarConfig.list) {
        if (subpackageRoutes.has(item.pagePath)) {
          throw new Error(`tabBar page ${item.pagePath} cannot reside inside a subpackage.`);
        }
      }
    }
    const allPagesForWeb = [
      ...mergedPages,
      ...subpackages.flatMap((sub) => Object.entries(sub.pages).map(([rel, entry]) => [`${sub.root}/${rel}`, entry])),
    ];
    const remoteFonts: Array<{ file: string; sourcePath: string; url: string; bytes: number }> = [];
    const remoteFontsDir = fonts?.mode === 'remote' ? join(staging, 'remote-fonts') : undefined;
    const fontsOutDir = fonts?.mode === 'remote' ? resolve(cwd, fonts.outDir ?? 'dist-fonts') : undefined;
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
      fonts,
      remoteFontsDir,
      remoteFonts,
      flowPackages,
      nativeComponents,
      reactCompiler,
      initialRenderingCache,
      renderOptimization,
      experimental,
      excludePaths: [staging, output, ...(webOutput ? [webOutput] : []), ...(fontsOutDir ? [fontsOutDir] : [])],
    };
    const projectOptions = {
      project: join(staging, 'project'),
      staging,
      cwd,
      pages: mergedPages,
      subpackages,
      preloadRule,
      hosts,
      plugins,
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
    };
    const webProjectOptions = web
      ? {
          project: join(staging, 'web'),
          staging,
          cwd,
          pages: allPagesForWeb,
          title: webOptions.title ?? projectName,
          ...options,
        }
      : undefined;
    const targets = [['project', output]];
    if (webOutput) targets.push(['web', webOutput]);
    return {
      staging,
      output,
      webOutput,
      fontsOutDir,
      remoteFonts,
      targets,
      pendingTabIcons,
      projectOptions,
      webProjectOptions,
      usedShims,
      stubbedModules,
      missingExports,
      experimental,
    };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

async function emitCompatibilityArtifacts(ctx: Awaited<ReturnType<typeof prepareBuild>>, warn = true) {
  if (ctx.pendingTabIcons.length) {
    await mkdir(join(ctx.staging, 'project', 'assets', 'tabbar'), { recursive: true });
    for (const [source, filename] of ctx.pendingTabIcons) {
      await writeFile(join(ctx.staging, 'project', 'assets', 'tabbar', filename), await readFile(source));
    }
  }
  const gaps = [...ctx.missingExports]
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([module, names]) => [...names].sort().map((name) => ({ module, name })));
  if (warn) {
    if (ctx.experimental?.componentFramework === 'glass-easel' || ctx.experimental?.renderer === 'skyline') {
      console.warn(
        `[react-native-weapp] Experimental rendering enabled (${ctx.experimental.renderer ?? 'webview'} / ${ctx.experimental.componentFramework ?? 'glass-easel'}); verify layout and host behavior on real WeChat DevTools and physical devices.`,
      );
    }
    if (ctx.usedShims.size) {
      console.warn(
        `[react-native-weapp] Compatibility shims resolved: ${[...ctx.usedShims].sort().join(', ')}. These may differ from native implementations; see the shim compatibility documentation.`,
      );
      for (const name of [...ctx.usedShims].sort()) {
        if (shimLimitations[name]) console.warn(`[react-native-weapp] ${name}: ${shimLimitations[name]}.`);
      }
    }
    if (ctx.stubbedModules.size)
      console.warn(
        `[react-native-weapp] Excluded modules resolved as stubs: ${[...ctx.stubbedModules].sort().join(', ')}. Calling them will throw; configure an alias if needed.`,
      );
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
  }
  const report = {
    version: 1,
    shims: [...ctx.usedShims].sort(),
    excludedModules: [...ctx.stubbedModules].sort(),
    missingExports: gaps,
  };
  await Promise.all(
    ctx.targets.map(([directory]) => json(join(ctx.staging, directory, 'compatibility-report.json'), report)),
  );
  if (ctx.fontsOutDir && ctx.remoteFonts.length) {
    await mkdir(join(ctx.staging, 'remote-fonts'), { recursive: true });
    await writeFile(join(ctx.staging, 'remote-fonts', generatedMarker), '');
    await json(join(ctx.staging, 'remote-fonts', 'remote-fonts.json'), ctx.remoteFonts);
    if (!ctx.targets.some(([name]) => name === 'remote-fonts')) {
      ctx.targets.push(['remote-fonts', ctx.fontsOutDir]);
    }
  }
}

export async function buildWeapp(config: Record<string, any>, cwd: string) {
  const ctx = await prepareBuild(config, cwd);
  let keepStaging = false;
  try {
    await writeProject(ctx.projectOptions);
    if (ctx.webProjectOptions) await writeWebProject(ctx.webProjectOptions);
    await emitCompatibilityArtifacts(ctx, true);
    await installOutputs(ctx.staging, ctx.targets);
    return ctx.output;
  } catch (error: any) {
    if (error.keepStaging) keepStaging = true;
    throw error;
  } finally {
    if (!keepStaging) await rm(ctx.staging, { recursive: true, force: true });
  }
}

export async function watchWeapp(
  config: Record<string, any>,
  cwd: string,
  callbacks: { onBuild?: (info: { output: string; webOutput?: string }) => void; onError?: (error: any) => void } = {},
) {
  const ctx = await prepareBuild(config, cwd);
  try {
    const preparedProject = await prepareProject(ctx.projectOptions);
    const preparedWeb = ctx.webProjectOptions ? await prepareWebProject(ctx.webProjectOptions) : undefined;
    let projectReady = false;
    let webReady = !preparedWeb;
    let initialSettled = false;
    let warned = false;
    let resolveInitial!: (value: { output: string; webOutput?: string; close: () => Promise<void> }) => void;
    let rejectInitial!: (error: any) => void;
    const initial = new Promise<{ output: string; webOutput?: string; close: () => Promise<void> }>((res, rej) => {
      resolveInitial = res;
      rejectInitial = rej;
    });
    const watchers: { close: () => Promise<void> }[] = [];
    const closeAll = async () => {
      await Promise.all(watchers.map((watcher) => watcher.close()));
      await rm(ctx.staging, { recursive: true, force: true });
    };
    const handleReady = async (target: 'project' | 'web') => {
      if (target === 'project') projectReady = true;
      else webReady = true;
      if (!projectReady || !webReady) return;
      await emitCompatibilityArtifacts(ctx, !warned);
      warned = true;
      await syncOutputs(ctx.staging, ctx.targets);
      if (!initialSettled) {
        initialSettled = true;
        resolveInitial({ output: ctx.output, webOutput: ctx.webOutput, close: closeAll });
      }
      callbacks.onBuild?.({ output: ctx.output, webOutput: ctx.webOutput });
    };
    const handleError = (error: any) => {
      if (!initialSettled) {
        initialSettled = true;
        void closeAll().finally(() => rejectInitial(error));
      } else {
        callbacks.onError?.(error);
      }
    };
    watchers.push(watchProject(preparedProject, () => handleReady('project'), handleError));
    if (preparedWeb) watchers.push(watchWebProject(preparedWeb, () => handleReady('web'), handleError));
    return await initial;
  } catch (error) {
    await rm(ctx.staging, { recursive: true, force: true });
    throw error;
  }
}
