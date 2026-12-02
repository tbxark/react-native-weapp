import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { sourceExtensions } from '../source-extensions.js';

const ignoredSuffix = /\.(test|spec|web|ios|android)$/;
const ignoredFile = /^(html|api|middleware|native-intent)\./;

function segmentsOf(pattern) {
  if (pattern === '/') return [];
  return pattern.split('/').filter(Boolean).map((part) => {
    if (/^\[\.\.\..+\]$/.test(part)) return { type: 'rest', name: part.slice(4, -1) };
    if (/^\[.+\]$/.test(part)) return { type: 'param', name: part.slice(1, -1) };
    return { type: 'static', value: part };
  });
}

export function patternOf(name) {
  const parts = name.split('/').filter(Boolean);
  if (parts.at(-1) === 'index') parts.pop();
  return `/${parts.filter((part) => !/^\(.*\)$/.test(part)).join('/')}`;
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
    if (entry.isDirectory()) {
      if (entry.name.startsWith('_')) continue;
      const nested = await walk(join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
      output.files.push(...nested.files);
      output.layouts.push(...nested.layouts);
      continue;
    }
    const priority = sourceExtensions.findIndex((extension) => entry.name.endsWith(extension));
    if (priority < 0 || entry.name.endsWith('.d.ts')) continue;
    const base = entry.name.slice(0, -sourceExtensions[priority].length);
    if (ignoredSuffix.test(base)) continue;
    const file = join(dir, entry.name);
    if (base === '_layout') {
      output.layouts.push({ file, dir: prefix, priority });
      continue;
    }
    if (base.startsWith('_') || (base.startsWith('+') && base !== '+not-found') || ignoredFile.test(entry.name)) continue;
    output.files.push({ name: prefix ? `${prefix}/${base}` : base, file, priority });
  }
  return output;
}

export async function scanAppDir(appDir, { initialRoute = '/' } = {}) {
  const { files, layouts } = await walk(appDir);
  const byName = new Map();
  for (const file of files) {
    const previous = byName.get(file.name);
    if (!previous || file.priority < previous.priority) byName.set(file.name, file);
  }
  const layoutsByDir = new Map();
  for (const layout of layouts) {
    const previous = layoutsByDir.get(layout.dir);
    if (!previous || layout.priority < previous.priority) layoutsByDir.set(layout.dir, layout);
  }
  const routes = [];
  for (const item of byName.values()) {
    const pattern = patternOf(item.name);
    const parts = item.name.split('/');
    const layoutFiles = [];
    for (let depth = 0; depth < parts.length; depth++) {
      const layout = layoutsByDir.get(parts.slice(0, depth).join('/'));
      if (layout) layoutFiles.push(layout.file);
    }
    routes.push({
      name: item.name,
      file: item.file,
      layouts: layoutFiles,
      pattern,
      segments: segmentsOf(pattern),
      page: pagePathOf(pattern),
      notFound: item.name === '+not-found',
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
