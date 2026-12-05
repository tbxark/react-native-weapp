import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as runtime from '../src/index.js';
import * as wxRuntime from '../src/wx.js';
import { hosts, templateDepth } from '../packages/host-spec/src/host.js';
import { templatesSource } from '../packages/cli/src/build/template.js';
import { shimMap } from '../packages/shims/src/shims/index.js';
import { renderToHTML } from '../src/web.js';

test('every host attribute and event is generated at every WXML depth', () => {
  const wxml = templatesSource();
  for (const [name, { attributes = [], events = [], optionalEvents = [] }] of Object.entries(hosts)) {
    const elements = [...wxml.matchAll(new RegExp(`<${name}\\s[^>]*>`, 'g'))];
    const hasTouchmoveBranch = optionalEvents.includes('touchmove');
    assert.equal(elements.length, hasTouchmoveBranch ? templateDepth * 2 : templateDepth, name);
    let touchmoveCount = 0;
    for (const [element] of elements) {
      assert.equal([...element.matchAll(/(?:^|\s)id="/g)].length, 1, `${name} has one id`);
      for (const attribute of attributes) {
        const binding =
          attribute === 'id'
            ? ` id="{{node.attributes['id'] || node.testID}}"`
            : ` ${attribute}="{{node.attributes['${attribute}']}}"`;
        assert.ok(element.includes(binding), `${name}.${attribute}`);
      }
      for (const event of events) {
        assert.ok(element.includes(` bind${event}="onWeappEvent"`), `${name}.${event}`);
        assert.ok(element.includes(' data-node-id="{{node.id}}"'), `${name} event target`);
      }
      if (element.includes(' bindtouchmove="onWeappEvent"')) {
        assert.ok(element.includes(`node.type === '${name}' && node.watchMove`), `${name}.touchmove watch branch`);
        touchmoveCount++;
      } else {
        assert.equal(element.includes('bindtouchmove'), false, `${name} avoids empty bindtouchmove expressions`);
      }
    }
    if (hasTouchmoveBranch) assert.equal(touchmoveCount, templateDepth, `${name} touchmove branch count`);
  }
});

test('the Web tag mapping explicitly covers every host and renders its mapped element', () => {
  const path = fileURLToPath(new URL('../packages/web/src/web/web.ts', import.meta.url));
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((item) => ts.isIdentifier(item.name) && item.name.text === 'tags');
  assert.ok(declaration?.initializer && ts.isObjectLiteralExpression(declaration.initializer));
  const tags = new Map(
    declaration.initializer.properties.map((property) => {
      assert.ok(ts.isPropertyAssignment(property));
      assert.ok(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name));
      assert.ok(ts.isStringLiteral(property.initializer));
      return [property.name.text, property.initializer.text];
    }),
  );
  for (const name of Object.keys(hosts)) {
    assert.ok(tags.has(name), `Missing Web mapping: ${name}`);
    const html = renderToHTML([{ id: 1, type: name, attributes: {}, children: [] }]);
    assert.match(html, new RegExp(`^<${tags.get(name)}(?:\\s|>)`), name);
  }
  const webSource = readFileSync(path, 'utf8');
  // Verify every host-specific attribute category and event dispatch path is handled in packages/web.
  for (const expectedCase of [
    "node.type === 'image'",
    "node.type === 'input'",
    "node.type === 'textarea'",
    "node.type === 'switch'",
    "node.type === 'picker'",
    "node.type === 'button'",
    "node.type === 'camera'",
    "node.type === 'map' || node.type === 'web-view'",
    "node.type === 'video'",
    "node.type === 'progress'",
    "node.type === 'root-portal'",
    "node.type === 'scroll-view'",
    "node.type === 'text'",
  ]) {
    assert.ok(webSource.includes(expectedCase), `Missing Web describe branch: ${expectedCase}`);
  }
  const imageHtml = renderToHTML([
    { id: 2, type: 'image', attributes: { src: '/a.png', mode: 'aspectFit', 'lazy-load': true }, children: [] },
  ]);
  assert.match(imageHtml, /object-fit:contain/);
  assert.match(imageHtml, /loading="lazy"/);
  const scrollHtml = renderToHTML([
    { id: 3, type: 'scroll-view', attributes: { 'scroll-x': true, 'scroll-y': false }, children: [] },
  ]);
  assert.match(scrollHtml, /overflow-x:auto;overflow-y:hidden/);
});

test('all runtime value exports have public declarations', () => {
  for (const [filename, exports] of [
    ['index', runtime],
    ['wx', wxRuntime],
  ] as const) {
    const path = fileURLToPath(new URL(`../types/${filename}.d.ts`, import.meta.url));
    const program = ts.createProgram([path], {
      module: ts.ModuleKind.NodeNext,
      target: ts.ScriptTarget.ES2022,
      strict: true,
    });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(path)!;
    const module = checker.getSymbolAtLocation(source)!;
    const declared = new Set(
      checker
        .getExportsOfModule(module)
        .filter((symbol) => {
          const value = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
          return Boolean(value.flags & ts.SymbolFlags.Value);
        })
        .map((symbol) => symbol.name),
    );
    assert.deepEqual(
      Object.keys(exports).filter((name) => !declared.has(name)),
      [],
      filename,
    );
  }
});

test('workspace imports stay inside their declared acyclic package boundaries', () => {
  const root = fileURLToPath(new URL('../packages/', import.meta.url));
  const names = ['host-spec', 'runtime', 'components', 'shims', 'cli', 'web'];
  const graph = new Map<string, string[]>();
  for (const name of names) {
    const directory = join(root, name);
    const pkg = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
    assert.equal(pkg.name, `@react-native-weapp/${name}`);
    const dependencies = Object.keys(pkg.dependencies ?? {})
      .filter((key) => key.startsWith('@react-native-weapp/'))
      .map((key) => key.slice('@react-native-weapp/'.length));
    assert.ok(
      dependencies.every((dependency) => names.includes(dependency)),
      name,
    );
    graph.set(name, dependencies);
    let count = 0;
    function visit(path: string) {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        const file = join(path, entry.name);
        if (entry.isDirectory()) {
          visit(file);
          continue;
        }
        if (!entry.name.endsWith('.ts')) continue;
        count++;
        const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
        function validate(specifier: ts.Expression | undefined) {
          if (!specifier || !ts.isStringLiteral(specifier)) return;
          assert.ok(
            specifier.text !== 'react-native-weapp' && !specifier.text.startsWith('react-native-weapp/'),
            `${file} imports the facade`,
          );
          if (specifier.text.startsWith('.')) {
            const target = relative(directory, resolve(dirname(file), specifier.text));
            assert.ok(
              target !== '..' && !target.startsWith(`..${sep}`) && !isAbsolute(target),
              `${file} imports outside ${name}`,
            );
          } else if (specifier.text.startsWith('@react-native-weapp/')) {
            const target = specifier.text.slice('@react-native-weapp/'.length).split('/')[0];
            assert.ok(dependencies.includes(target), `${file} imports undeclared package ${target}`);
          }
        }
        function scan(node: ts.Node) {
          if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) validate(node.moduleSpecifier);
          if (
            ts.isCallExpression(node) &&
            (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
              (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
          )
            validate(node.arguments[0]);
          ts.forEachChild(node, scan);
        }
        scan(source);
      }
    }
    visit(join(directory, 'src'));
    assert.ok(count > 0, `${name} has source files`);
  }
  function check(name: string, stack: Set<string>) {
    assert.ok(!stack.has(name), `workspace dependency cycle at ${name}`);
    const next = new Set([...stack, name]);
    for (const dependency of graph.get(name)!) check(dependency, next);
  }
  for (const name of names) check(name, new Set());
});

test('README lists the planned Expo shims and their compatibility gaps', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const rows = readme.split('\n').filter((line) => line.startsWith('| `'));
  for (const name of [
    'expo-clipboard',
    'expo-location',
    'expo-camera',
    'expo-image-picker',
    'expo-av',
    'expo-video',
    'expo-sharing',
    'expo-web-browser',
    'expo-media-library',
    'expo-notifications',
  ]) {
    assert.ok(
      rows.some((row) => row.startsWith(`| \`${name}\` |`) && /不可用|不支持|无法/.test(row)),
      name,
    );
  }
  assert.ok(readme.includes('`expo-media-library/legacy`'));
});

test('every registered shim specifier appears in the compatibility table', () => {
  const document = readFileSync(new URL('../docs/shims.md', import.meta.url), 'utf8');
  const names = new Set(
    document
      .split('\n')
      .filter((line) => line.startsWith('| `'))
      .flatMap((line) => [...line.split('|')[1].matchAll(/`([^`]+)`/g)].map((match) => match[1])),
  );
  assert.deepEqual(
    Object.keys(shimMap).filter((name) => !names.has(name)),
    [],
  );
});
