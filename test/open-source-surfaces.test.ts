import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import ts from 'typescript';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const samples = ['expo-camera-surface', 'bluesky-surface'];
const fixture = (sample: string) => fileURLToPath(new URL(`./fixtures/${sample}/`, import.meta.url));
function imports(source: string, file: string): any {
  const declarations: Record<string, string[]> = {};
  let count = 0;
  for (const statement of ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true).statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const module = statement.moduleSpecifier.text;
    if (module === 'react' || module === 'react/jsx-runtime' || module.startsWith('.')) continue;
    count++;
    const names = (declarations[module] ??= []);
    if (statement.importClause?.name) names.push('default');
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) names.push('*');
    else if (bindings) for (const element of bindings.elements) names.push((element.propertyName ?? element.name).text);
  }
  return { declarations, count };
}

test('open-source corpus retains pinned imports, type erasure, re-exports and MIT notices', async () => {
  for (const sample of samples) {
    const root = fixture(sample);
    const manifest = JSON.parse(await readFile(join(root, 'source.json'), 'utf8'));
    assert.match(manifest.commit, /^[0-9a-f]{40}$/);
    const license = await readFile(join(root, 'LICENSE'));
    const blob = createHash('sha1').update(`blob ${license.length}\0`).update(license).digest('hex');
    assert.equal(blob, manifest.licenseBlob, 'the complete upstream license must remain intact');
    let declarations = 0;
    let bindings = 0;
    let runtimeBindings = 0;
    let reexports = 0;
    let reexportBindings = 0;
    const specifiers = new Set<string>();
    for (const entry of manifest.sources) {
      assert.match(entry.blob, /^[0-9a-f]{40}$/);
      const source = await readFile(join(root, entry.fixture), 'utf8');
      const parsed = imports(source, entry.fixture);
      assert.deepEqual(parsed.declarations, entry.imports, entry.path);
      declarations += parsed.count;
      for (const [module, names] of Object.entries<string[]>(parsed.declarations)) {
        specifiers.add(module);
        bindings += names.length;
      }
      const emitted = ts.transpileModule(source, {
        fileName: entry.fixture,
        compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
      }).outputText;
      runtimeBindings += Object.values<string[]>(imports(emitted, entry.fixture).declarations).reduce(
        (total, names) => total + names.length,
        0,
      );
      const exported: Record<string, string[]> = {};
      for (const statement of ts.createSourceFile(entry.fixture, source, ts.ScriptTarget.Latest, true).statements) {
        if (
          !ts.isExportDeclaration(statement) ||
          !statement.moduleSpecifier ||
          !ts.isStringLiteral(statement.moduleSpecifier) ||
          !statement.exportClause ||
          !ts.isNamedExports(statement.exportClause)
        )
          continue;
        exported[statement.moduleSpecifier.text] = statement.exportClause.elements.map(
          (element) => (element.propertyName ?? element.name).text,
        );
        reexports++;
        reexportBindings += statement.exportClause.elements.length;
      }
      assert.deepEqual(exported, entry.reexports ?? {});
    }
    assert.equal(declarations, manifest.importDeclarations);
    assert.equal(bindings, manifest.importBindings);
    assert.equal(runtimeBindings, manifest.runtimeImportBindings);
    assert.equal(specifiers.size, manifest.specifierCount);
    assert.equal(reexports, manifest.reexportDeclarations ?? 0);
    assert.equal(reexportBindings, manifest.reexportBindings ?? 0);
  }
});

function mount(output: string, wx: any): any {
  const modules = new Map<string, any>();
  let definition;
  let page;
  const load = (path: string) => {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(
      readFileSync(path, 'utf8'),
      {
        module,
        exports: module.exports,
        require: (id) => load(resolve(dirname(path), id)),
        Page(value) {
          definition = value;
        },
        Component() {},
        getCurrentPages: () => (page ? [page] : []),
        getApp: () => ({}),
        wx,
        console,
        setTimeout,
        clearTimeout,
        queueMicrotask,
      },
      { filename: path },
    );
    return module.exports;
  };
  load(join(output, 'pages/index/index.js'));
  const updates = new Set<() => void>();
  page = {
    ...definition,
    data: { tree: [] },
    revision: 0,
    setData(change: Record<string, any>, callback?: () => void) {
      for (const [path, value] of Object.entries(change)) {
        const keys = path.match(/[^.[\]]+/g)!;
        const parent = keys.slice(0, -1).reduce((node, key) => node[key], page.data);
        parent[keys.at(-1)!] = structuredClone(value);
      }
      callback?.();
      page.revision++;
      for (const update of [...updates]) update();
    },
  };
  const nodes = () => {
    const values: any[] = [];
    const visit = (node) => {
      values.push(node);
      for (const child of node.children ?? []) visit(child);
    };
    for (const node of page.data.tree) visit(node);
    return values;
  };
  const text = (id: string) => nodes().find((node) => node.testID === id).children[0].text;
  const click = async (id: string, expected: string | ((value: string) => boolean)) => {
    const revision = page.revision;
    const completed = new Promise<void>((resolve) => {
      const check = () => {
        const value = text('result');
        if (page.revision > revision && (typeof expected === 'string' ? value === expected : expected(value))) {
          updates.delete(check);
          resolve();
        }
      };
      updates.add(check);
    });
    const node = nodes().find((node) => node.testID === id);
    page.onWeappEvent({ type: 'tap', currentTarget: { dataset: { nodeId: node.id } }, detail: {}, changedTouches: [] });
    await completed;
  };
  page.onLoad({});
  return { page, nodes, text, click };
}

test(
  'real open-source import surfaces build only with declared adaptations and preserve capability failures in both renderers',
  { timeout: 30000 },
  async (t) => {
    const reports: string[] = [];
    for (const sample of samples) {
      const cwd = await mkdtemp(join(tmpdir(), `react-native-weapp-${sample}-`));
      t.after(() => rm(cwd, { recursive: true, force: true }));
      await cp(fixture(sample), cwd, { recursive: true });
      const manifest = JSON.parse(await readFile(join(cwd, 'source.json'), 'utf8'));
      const original = join(cwd, 'unadapted.config.mjs');
      await writeFile(original, 'export default { pages: { "pages/index/index": "./App.tsx" } };');
      if (manifest.unregisteredSpecifiers.length) {
        await assert.rejects(run(process.execPath, [cli, original]), /Could not resolve/);
      }
      for (const module of manifest.unregisteredSpecifiers) {
        await writeFile(
          join(cwd, 'unresolved.tsx'),
          `import * as Surface from ${JSON.stringify(module)}; import { Text } from 'react-native'; export default function App() { return <Text>{Object.keys(Surface).join(',')}</Text>; }`,
        );
        await writeFile(original, 'export default { pages: { "pages/index/index": "./unresolved.tsx" } };');
        await assert.rejects(run(process.execPath, [cli, original]), (error: any) => {
          assert.match(error.stderr, /Could not resolve/);
          assert.ok(error.stderr.includes(module), module);
          return true;
        });
      }
      const built = await run(process.execPath, [cli, join(cwd, 'weapp.config.mjs')]);
      assert.doesNotMatch(built.stdout + built.stderr, /SHIMMED_EXPORT|exports used but not provided/);
      const native = join(cwd, 'dist-weapp/compatibility-report.json');
      const web = join(cwd, 'dist-web/compatibility-report.json');
      const report = JSON.parse(await readFile(native, 'utf8'));
      assert.deepEqual(report.missingExports, []);
      assert.deepEqual(report.excludedModules, []);
      assert.deepEqual(JSON.parse(await readFile(web, 'utf8')), report);
      for (const module of manifest.unregisteredSpecifiers)
        assert.ok(!report.shims.includes(module), 'user adapters must not be counted as shipped shims');
      const provided = [
        ...new Set(
          manifest.sources.flatMap((entry) => [...Object.keys(entry.imports), ...Object.keys(entry.reexports ?? {})]),
        ),
      ].filter((module) => module !== 'react-native' && !manifest.unregisteredSpecifiers.includes(module));
      assert.deepEqual(report.shims, provided.sort());
      reports.push(`${sample}=${native}`, `${sample}=${web}`);
      const calls: any[] = [];
      let clipboard = '';
      const app = mount(join(cwd, 'dist-weapp'), {
        getAppBaseInfo: () => ({ SDKVersion: '3.8.0' }),
        getAppAuthorizeSetting: () => ({ cameraAuthorized: 'authorized', locationAuthorized: 'authorized' }),
        getSetting(options) {
          calls.push('getSetting');
          options.success({ authSetting: { 'scope.camera': true, 'scope.userLocation': true } });
        },
        authorize() {
          throw new Error('already authorized');
        },
        setClipboardData(options) {
          calls.push('setClipboardData');
          clipboard = options.data;
          options.success({});
        },
        getClipboardData(options) {
          calls.push('getClipboardData');
          options.success({ data: clipboard });
        },
        chooseMedia(options) {
          calls.push('chooseMedia');
          options.fail({ errMsg: 'chooseMedia:fail cancel' });
        },
      });
      t.after(() => app.page.onUnload());
      assert.match(app.text('sample'), /import surface/);
      assert.doesNotMatch(app.text('metadata'), /undefined/);
      if (sample === 'expo-camera-surface') {
        await app.click('get', (value) => value.startsWith('{'));
        assert.equal(JSON.parse(app.text('result')).granted, true);
        await app.click('request', (value) => value.startsWith('{'));
        assert.equal(app.text('permission'), 'granted');
        await app.click('probe', 'ERR_CAMERA_UNAVAILABLE');
        await app.click('icons', 'RNW_CORPUS_ADAPTER_UNAVAILABLE');
        assert.deepEqual(calls, ['getSetting', 'getSetting']);
      } else {
        await app.click('copy', 'true');
        await app.click('paste', '"surface-test"');
        await app.click('location', (value) => value.startsWith('{'));
        assert.equal(JSON.parse(app.text('result')).granted, true);
        await app.click('picker', '{"canceled":true,"assets":null}');
        for (const [id, code] of [
          ['geocode', 'ERR_LOCATION_UNAVAILABLE'],
          ['permissionHook', '"function"'],
          ['notifications', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
          ['badgeGet', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
          ['badgeSet', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
          ['available', 'false'],
          ['sharing', 'ERR_SHARING_UNAVAILABLE'],
          ['browser', 'ERR_WEB_BROWSER_UNAVAILABLE'],
          ['asset', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
          ['album', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
          ['mediaPermission', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
          ['mediaHook', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
        ])
          await app.click(id, code);
        assert.deepEqual(calls, ['setClipboardData', 'getClipboardData', 'getSetting', 'chooseMedia']);
      }
      const counter = app.nodes().find((node) => node.testID === 'counter');
      app.page.onWeappEvent({
        type: 'tap',
        currentTarget: { dataset: { nodeId: counter.id } },
        detail: {},
        changedTouches: [],
      });
      assert.equal(app.text('count'), '1');
      const dom = new JSDOM(await readFile(join(cwd, 'dist-web/index.html'), 'utf8'), {
        runScripts: 'outside-only',
        url: 'http://localhost/',
      });
      t.after(() => dom.window.close());
      let nativeCalls = 0;
      const forbidden = () => {
        nativeCalls++;
        throw new Error('Web must not call native capability APIs');
      };
      dom.window.wx = Object.fromEntries(
        [
          'getSetting',
          'authorize',
          'getAppAuthorizeSetting',
          'chooseMedia',
          'getLocation',
          'setClipboardData',
          'getClipboardData',
          'shareFileMessage',
          'requestSubscribeMessage',
          'requestPayment',
          'saveImageToPhotosAlbum',
          'saveVideoToPhotosAlbum',
        ].map((name) => [name, forbidden]),
      );
      dom.window.open = forbidden;
      dom.window.eval(await readFile(join(cwd, 'dist-web/app.js'), 'utf8'));
      const text = (id: string) => dom.window.document.querySelector(`[data-testid="${id}"]`)?.textContent;
      assert.match(text('sample')!, /import surface/);
      assert.doesNotMatch(text('metadata')!, /undefined/);
      const webClick = (id: string, expected: string) =>
        new Promise<void>((resolve) => {
          const observer = new dom.window.MutationObserver(() => {
            if (text('result') === expected) {
              observer.disconnect();
              resolve();
            }
          });
          observer.observe(dom.window.document.body, { subtree: true, childList: true, characterData: true });
          dom.window.document
            .querySelector(`[data-testid="${id}"]`)!
            .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
        });
      const webChecks =
        sample === 'expo-camera-surface'
          ? [
              ['get', 'ERR_CAMERA_UNAVAILABLE'],
              ['request', 'ERR_CAMERA_UNAVAILABLE'],
              ['probe', 'ERR_CAMERA_UNAVAILABLE'],
              ['icons', 'RNW_CORPUS_ADAPTER_UNAVAILABLE'],
            ]
          : [
              ['location', 'ERR_LOCATION_UNAVAILABLE'],
              ['picker', 'ERR_IMAGE_PICKER_UNAVAILABLE'],
              ['available', 'false'],
              ['permissionHook', '"function"'],
              ['notifications', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
              ['badgeGet', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
              ['badgeSet', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
              ['sharing', 'ERR_SHARING_UNAVAILABLE'],
              ['browser', 'ERR_WEB_BROWSER_UNAVAILABLE'],
              ['asset', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
              ['album', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
              ['mediaPermission', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
              ['mediaHook', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
            ];
      for (const [id, code] of webChecks) await webClick(id, code);
      dom.window.document
        .querySelector('[data-testid="counter"]')!
        .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      assert.equal(text('count'), '1');
      assert.equal(nativeCalls, 0);
    }
    const script = fileURLToPath(new URL('../scripts/report-compatibility.ts', import.meta.url));
    const summary = JSON.parse((await run(process.execPath, ['--import', 'tsx', script, ...reports])).stdout);
    assert.deepEqual(summary, { samples: ['bluesky-surface', 'expo-camera-surface'], missingExports: [] });
  },
);
