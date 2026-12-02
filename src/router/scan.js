import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const sourcePattern = /\.(tsx|ts|jsx|js)$/;
// Keep this order in sync with the build resolver's source extensions.
const sourceExtensions = [
  '.weapp.tsx', '.weapp.ts', '.weapp.jsx', '.weapp.js',
  '.native.tsx', '.native.ts', '.native.jsx', '.native.js',
  '.tsx', '.ts', '.jsx', '.js',
];
const ignoredFile = (name) => name.endsWith('.d.ts')
  || /\.(test|spec)\.[tj]sx?$/.test(name)
  || /^(html|api|middleware|native-intent)\./.test(name.replace(/^\+/, ''));

function stripMarkers(base) {
  return base.replace(/\.(weapp|native)$/, '');
}
function isPlatformVariant(base) {
  return /\.(web|ios|android)$/.test(base);
}
function compareSources(a, b) {
  const priority = (name) => sourceExtensions.findIndex((extension) => name.endsWith(extension));
  return priority(a) - priority(b) || (a < b ? -1 : a > b ? 1 : 0);
}

function segmentsOf(pattern) {
  if (pattern === '/') return [];
  return pattern.split('/').filter(Boolean).map((part) => {
    if (/^\[\.\.\..+\]$/.test(part)) return { type: 'rest', name: part.slice(4, -1) };
    if (/^\[.+\]$/.test(part)) return { type: 'param', name: part.slice(1, -1) };
    return { type: 'static', value: part };
  });
}

export function patternOf(name) {
  const parts = name.split('/').filter((part) => part && !/^\(.*\)$/.test(part) && part !== 'index');
  if (!parts.length) return '/';
  return `/${parts.join('/')}`;
}

export function pagePathOf(pattern) {
  if (pattern === '/') return 'pages/index/index';
  const mapped = pattern.split('/').filter(Boolean).map((part) => {
    if (/^\[\.\.\..+\]$/.test(part)) return '_rest_';
    if (/^\[.+\]$/.test(part)) return `_${part.slice(1, -1)}_`.replace(/[^\w-]/g, '-');
    if (part.startsWith('+')) return '_' + part.slice(1).replace(/[^\w-]/g, '-');
    return part.replace(/[^\w-]/g, '-');
  });
  const base = `pages/${mapped.join('/')}`;
  return mapped.length === 1 ? `${base}/index` : base;
}

async function walk(dir, prefix = '') {
  const output = { files: [], layouts: [] };
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return output;
  }
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name.startsWith('_')) continue;
      const nested = await walk(join(dir, entry.name), rel);
      output.files.push(...nested.files);
      output.layouts.push(...nested.layouts);
      continue;
    }
    if (!sourcePattern.test(entry.name)) continue;
    const base = entry.name.replace(sourcePattern, '');
    if (entry.name.endsWith('.d.ts') || /\.(test|spec)\.[tj]sx?$/.test(entry.name)) continue;
    if (isPlatformVariant(stripMarkers(base))) continue;
    if (base.startsWith('+') && !base.startsWith('+not-found')) continue;
    if (/^\+(html|api|middleware|native-intent)/.test(base)) continue;
    if (base === '_layout' || base.startsWith('_layout.')) {
      output.layouts.push({ rel, abs: join(dir, entry.name), dir: prefix });
      continue;
    }
    if (base.startsWith('_')) continue;
    if (ignoredFile(entry.name)) continue;
    output.files.push({ rel, abs: join(dir, entry.name), base: stripMarkers(base) });
  }
  return output;
}

export async function scanAppDir(appDir, { initialRoute = '/' } = {}) {
  const { files, layouts } = await walk(appDir);
  const byName = new Map();
  for (const file of files) {
    const relNoExt = file.rel.replace(sourcePattern, '').replace(/\.(weapp|native)$/, '');
    const dirParts = relNoExt.split('/').slice(0, -1);
    const base = relNoExt.split('/').pop();
    const nameParts = [...dirParts];
    nameParts.push(base);
    const name = nameParts.join('/') || 'index';
    const previous = byName.get(name);
    if (!previous || compareSources(file.abs, previous.file) < 0) {
      byName.set(name, { name, file: file.abs, rel: relNoExt });
    }
  }
  const layoutsByDir = new Map();
  for (const layout of layouts) {
    const previous = layoutsByDir.get(layout.dir);
    if (!previous || compareSources(layout.abs, previous.abs) < 0) layoutsByDir.set(layout.dir, layout);
  }
  const selectedLayouts = [...layoutsByDir.values()].sort((a, b) => a.rel.localeCompare(b.rel));
  const routes = [];
  for (const item of byName.values()) {
    const pattern = item.name.startsWith('+not-found') ? '/+not-found' : patternOf(item.name);
    const dirParts = item.rel.split('/').slice(0, -1);
    const layoutFiles = [];
    for (const layout of selectedLayouts) {
      const layoutDir = layout.dir;
      const depth = layoutDir ? layoutDir.split('/').length : 0;
      if (dirParts.slice(0, depth).join('/') === layoutDir) layoutFiles.push(layout.abs);
    }
    layoutFiles.sort((a, b) => a.split('/').length - b.split('/').length);
    routes.push({
      name: item.name,
      file: item.file,
      layouts: layoutFiles,
      pattern,
      segments: segmentsOf(pattern),
      page: pagePathOf(pattern),
      notFound: item.name.startsWith('+not-found'),
    });
  }
  const collisions = new Map();
  for (const route of routes) {
    if (collisions.has(route.page)) {
      throw new Error(`Routes ${collisions.get(route.page)} and ${route.file} map to the same WeChat page ${route.page}.`);
    }
    collisions.set(route.page, route.file);
  }
  const rank = (route) => route.notFound ? 3 : route.segments.some((segment) => segment.type === 'rest') ? 2 : route.segments.some((segment) => segment.type === 'param') ? 1 : 0;
  routes.sort((a, b) => rank(a) - rank(b));
  const initial = routes.find((route) => route.pattern === initialRoute && !route.notFound)
    ?? routes.find((route) => !route.notFound && route.segments.every((segment) => segment.type === 'static'));
  const ordered = initial ? [initial, ...routes.filter((route) => route !== initial)] : routes;
  const notFound = routes.find((route) => route.notFound) ?? null;
  const manifest = {
    routes: ordered.map((route) => ({ name: route.name, pattern: route.pattern, segments: route.segments, page: route.page })),
    notFound: notFound?.page ?? null,
    tabs: [],
  };
  return { routes: ordered, manifest, initial };
}
