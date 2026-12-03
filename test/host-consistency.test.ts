import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as runtime from '../src/index.js';
import * as wxRuntime from '../src/wx.js';
import { hosts, templateDepth } from '../src/runtime/host.js';
import { templatesSource } from '../src/build/template.js';
import { shimMap } from '../src/shims/index.js';
import { renderToHTML } from '../src/web.js';

test('every host attribute and event is generated at every WXML depth', () => {
  const wxml = templatesSource();
  for (const [name, { attributes = [], events = [] }] of Object.entries(hosts)) {
    const elements = [...wxml.matchAll(new RegExp(`<${name}\\s[^>]*>`, 'g'))];
    assert.equal(elements.length, templateDepth, name);
    for (const [element] of elements) {
      assert.equal([...element.matchAll(/(?:^|\s)id="/g)].length, 1, `${name} has one id`);
      for (const attribute of attributes) {
        const binding = attribute === 'id' ? ` id="{{node.attributes['id'] || node.testID}}"` : ` ${attribute}="{{node.attributes['${attribute}']}}"`;
        assert.ok(element.includes(binding), `${name}.${attribute}`);
      }
      for (const event of events) {
        assert.ok(element.includes(` bind${event}="onWeappEvent"`), `${name}.${event}`);
        assert.ok(element.includes(' data-node-id="{{node.id}}"'), `${name} event target`);
      }
    }
  }
});

test('the Web tag mapping explicitly covers every host and renders its mapped element', () => {
  const path = fileURLToPath(new URL('../src/web/web.ts', import.meta.url));
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((item) => ts.isIdentifier(item.name) && item.name.text === 'tags');
  assert.ok(declaration?.initializer && ts.isObjectLiteralExpression(declaration.initializer));
  const tags = new Map(declaration.initializer.properties.map((property) => {
    assert.ok(ts.isPropertyAssignment(property));
    assert.ok(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name));
    assert.ok(ts.isStringLiteral(property.initializer));
    return [property.name.text, property.initializer.text];
  }));
  for (const name of Object.keys(hosts)) {
    assert.ok(tags.has(name), `Missing Web mapping: ${name}`);
    const html = renderToHTML([{ id: 1, type: name, attributes: {}, children: [] }]);
    assert.match(html, new RegExp(`^<${tags.get(name)}(?:\\s|>)`), name);
  }
});

test('all runtime value exports have public declarations', () => {
  for (const [filename, exports] of [['index', runtime], ['wx', wxRuntime]] as const) {
    const path = fileURLToPath(new URL(`../types/${filename}.d.ts`, import.meta.url));
    const program = ts.createProgram([path], { module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2022, strict: true });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(path)!;
    const module = checker.getSymbolAtLocation(source)!;
    const declared = new Set(checker.getExportsOfModule(module).filter((symbol) => {
      const value = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      return Boolean(value.flags & ts.SymbolFlags.Value);
    }).map((symbol) => symbol.name));
    assert.deepEqual(Object.keys(exports).filter((name) => !declared.has(name)), [], filename);
  }
});

test('API, component and shim layers do not import the React Native facade', () => {
  const facade = fileURLToPath(new URL('../src/index.ts', import.meta.url));
  for (const directory of ['apis', 'components', 'shims']) {
    const base = new URL(`../src/${directory}/`, import.meta.url);
    for (const filename of readdirSync(base).filter(name => name.endsWith('.ts'))) {
      const url = new URL(filename, base);
      const source = ts.createSourceFile(fileURLToPath(url), readFileSync(url, 'utf8'), ts.ScriptTarget.Latest, true);
      for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
        const specifier = statement.moduleSpecifier;
        if (!specifier || !ts.isStringLiteral(specifier) || !specifier.text.startsWith('.')) continue;
        const target = fileURLToPath(new URL(specifier.text, url)).replace(/\.js$/, '.ts');
        assert.notEqual(target, facade, `${directory}/${filename} imports the facade`);
      }
    }
  }
});

test('every registered shim specifier appears in the compatibility table', () => {
  const document = readFileSync(new URL('../docs/shims.md', import.meta.url), 'utf8');
  const names = new Set(document.split('\n').filter((line) => line.startsWith('| `'))
    .flatMap((line) => [...line.split('|')[1].matchAll(/`([^`]+)`/g)].map((match) => match[1])));
  assert.deepEqual(Object.keys(shimMap).filter((name) => !names.has(name)), []);
});
