import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { components as compatibilityEntry, packageRoots } from './paths.js';

function realPath(path: any) {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

function containsPath(parent: any, path: any) {
  const rel = relative(parent, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

function hasNodeModules(path: any) {
  return path.split(/[\\/]/).includes('node_modules');
}

function children(node: any) {
  const result: any[] = [];
  for (const value of Object.values(node) as any[]) {
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof item.type === 'string') result.push(item);
    } else if (value && typeof value.type === 'string') {
      result.push(value);
    }
  }
  return result;
}

function addPattern(pattern: any, names: any) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      names.add(pattern.name);
      break;
    case 'RestElement':
      addPattern(pattern.argument, names);
      break;
    case 'AssignmentPattern':
      addPattern(pattern.left, names);
      break;
    case 'ArrayPattern':
      for (const item of pattern.elements) addPattern(item, names);
      break;
    case 'ObjectPattern':
      for (const item of pattern.properties)
        addPattern(item.type === 'RestElement' ? item.argument : item.value, names);
      break;
    case 'TSParameterProperty':
      addPattern(pattern.parameter, names);
      break;
  }
}

// The parser exposes ESTree, not its semantic symbol table. Build conservative
// lexical scopes in a separate pass, so declarations shadow even before their
// textual position (including hoisted var and destructuring declarations).
function analyzeScopes(program: any) {
  const scopes = new WeakMap();
  const identifiers = new Set();
  let hasDirectEval = false;
  const root = { parent: null, names: new Set(), varScope: true };

  function visit(node: any, parentScope: any) {
    if (node.type === 'Identifier' || node.type === 'JSXIdentifier') identifiers.add(node.name);
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === 'eval')
      hasDirectEval = true;

    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'ClassDeclaration' ||
      node.type === 'TSEnumDeclaration' ||
      node.type === 'TSModuleDeclaration' ||
      node.type === 'TSImportEqualsDeclaration' ||
      node.type === 'TSDeclareFunction'
    ) {
      addPattern(node.id, parentScope.names);
    }

    const functionScope =
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression';
    const classScope = node.type === 'ClassDeclaration' || node.type === 'ClassExpression';
    const isScope =
      functionScope ||
      classScope ||
      node.type === 'BlockStatement' ||
      node.type === 'StaticBlock' ||
      node.type === 'CatchClause' ||
      node.type === 'SwitchStatement' ||
      node.type === 'ForStatement' ||
      node.type === 'ForInStatement' ||
      node.type === 'ForOfStatement' ||
      node.type === 'TSModuleDeclaration';
    const scope = isScope
      ? {
          parent: parentScope,
          names: new Set(),
          varScope: functionScope || node.type === 'StaticBlock' || node.type === 'TSModuleDeclaration',
        }
      : parentScope;
    scopes.set(node, scope);

    if (functionScope) {
      if (node.id) addPattern(node.id, scope.names);
      for (const param of node.params) addPattern(param, scope.names);
    } else if (classScope && node.id) {
      addPattern(node.id, scope.names);
    } else if (node.type === 'CatchClause') {
      addPattern(node.param, scope.names);
    }

    if (node.type === 'VariableDeclaration') {
      let target = scope;
      if (node.kind === 'var') while (!target.varScope) target = target.parent;
      for (const declaration of node.declarations) addPattern(declaration.id, target.names);
    }
    for (const child of children(node)) visit(child, scope);
  }

  visit(program, root);
  return { scopes, identifiers, hasDirectEval, root };
}

function isImported(name: any, kind: any, scope: any, root: any, imports: any) {
  if (imports.get(name) !== kind) return false;
  for (let current = scope; current && current !== root; current = current.parent) {
    if (current.names.has(name)) return false;
  }
  return !root.names.has(name);
}

// Match the JSX transform's line-based whitespace normalization. In particular,
// spaces on a single line are real children of a View, not indentation.
function jsxText(value: any) {
  const lines = value.split(/\r\n|[\n\r\u2028\u2029]/);
  let lastNonEmpty = 0;
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i])) lastNonEmpty = i;
  let result = '';
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\t/g, ' ');
    if (i !== 0) line = line.replace(/^ +/, '');
    if (i !== lines.length - 1) line = line.replace(/ +$/, '');
    if (line) result += line + (i !== lastNonEmpty ? ' ' : '');
  }
  return result;
}

function shapeFor(element: any, imports: any, scopes: any, root: any) {
  const nodes: any[] = [];
  let hosts = 0;

  function scan(node: any, path: any, expected?: any) {
    if (node.type !== 'JSXElement') return false;
    const opening = node.openingElement;
    const name = opening.name;
    if (name.type !== 'JSXIdentifier' || /^[a-z]/.test(name.name)) return false;
    const kind = imports.get(name.name);
    if (
      (kind !== 'view' && kind !== 'text') ||
      (expected && kind !== expected) ||
      !isImported(name.name, kind, scopes.get(node), root, imports)
    )
      return false;
    if (
      opening.attributes.some(
        (attribute: any) =>
          attribute.type !== 'JSXAttribute' ||
          attribute.name.type !== 'JSXIdentifier' ||
          attribute.name.name !== 'style',
      )
    )
      return false;

    nodes.push({ path, type: kind, slot: nodes.length });
    hosts++;
    if (kind === 'text') {
      const meaningful = node.children.filter((child: any) => {
        if (child.type === 'JSXText') return jsxText(child.value) !== '';
        return child.type !== 'JSXExpressionContainer' || child.expression.type !== 'JSXEmptyExpression';
      });
      if (meaningful.length !== 1) return false;
      const child = meaningful[0];
      if (child.type === 'JSXText') {
        if (!jsxText(child.value)) return false;
      } else if (child.type === 'JSXExpressionContainer') {
        // An expression is one runtime text slot; nested JSX, conditions and
        // logical branches are deliberately outside the first-stage subset.
        const pending = [child.expression];
        while (pending.length) {
          const part = pending.pop();
          if (
            part.type === 'JSXElement' ||
            part.type === 'JSXFragment' ||
            part.type === 'SpreadElement' ||
            part.type === 'ConditionalExpression' ||
            part.type === 'LogicalExpression'
          )
            return false;
          pending.push(...children(part));
        }
      } else {
        return false;
      }
      nodes.push({ path: [...path, 0], type: '#text', slot: nodes.length });
      return true;
    }

    let index = 0;
    for (const child of node.children) {
      if (child.type === 'JSXText' && !jsxText(child.value)) continue;
      if (child.type === 'JSXExpressionContainer' && child.expression.type === 'JSXEmptyExpression') continue;
      if (!scan(child, [...path, index++])) return false;
    }
    return true;
  }

  return scan(element, [], 'view') && hosts >= 2 ? nodes : null;
}

const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function vlq(value: any) {
  let number = value < 0 ? -value * 2 + 1 : value * 2;
  let encoded = '';
  do {
    let digit = number % 32;
    number = Math.floor(number / 32);
    if (number) digit |= 32;
    encoded += base64[digit];
  } while (number);
  return encoded;
}

// Only insertions are made. Map every original UTF-16 code unit, and mark
// inserted spans as unmapped rather than assigning them invented locations.
function insertWithMap(source: any, id: any, insertions: any) {
  const ordered = [...insertions].sort((a: any, b: any) => a.pos - b.pos || a.order - b.order);
  const output: any[] = [];
  const lines: any[][] = [[]];
  let generatedColumn = 0;
  let previousGenerated = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let previousOriginalLine = 0;
  let previousOriginalColumn = 0;
  let insertionIndex = 0;

  function segment(mapped: any) {
    let value = vlq(generatedColumn - previousGenerated);
    previousGenerated = generatedColumn;
    if (mapped) {
      value += vlq(0) + vlq(originalLine - previousOriginalLine) + vlq(originalColumn - previousOriginalColumn);
      previousOriginalLine = originalLine;
      previousOriginalColumn = originalColumn;
    }
    lines[lines.length - 1].push(value);
  }

  function generated(text: any) {
    if (!text) return;
    segment(false);
    output.push(text);
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '\n' && text[i - 1] === '\r') continue;
      if (char === '\n' || char === '\r' || char === '\u2028' || char === '\u2029') {
        lines.push([]);
        generatedColumn = 0;
        previousGenerated = 0;
      } else {
        generatedColumn++;
      }
    }
  }

  for (let pos = 0; pos <= source.length; pos++) {
    while (insertionIndex < ordered.length && ordered[insertionIndex].pos === pos)
      generated(ordered[insertionIndex++].text);
    if (pos === source.length) break;
    const char = source[pos];
    if (char === '\n' && source[pos - 1] === '\r') {
      output.push(char);
    } else if (char === '\n' || char === '\r' || char === '\u2028' || char === '\u2029') {
      output.push(char);
      lines.push([]);
      generatedColumn = 0;
      previousGenerated = 0;
      originalLine++;
      originalColumn = 0;
    } else {
      segment(true);
      output.push(char);
      generatedColumn++;
      originalColumn++;
    }
  }
  return {
    code: output.join(''),
    map: {
      version: 3,
      sources: [id],
      sourcesContent: [source],
      names: [],
      mappings: lines.map((line: any) => line.join(',')).join(';'),
    },
  };
}

/**
 * shapes is a build-owned Map<id, shape>. The helper is a default export taking
 * (element, shape) and returning the very same element. The caller owns the
 * collector's lifetime, build integration, and platform selection.
 */
export function createStaticIslandsPlugin({ cwd, helperPath, shapes = new Map(), excludePaths = [], stats = {} }: any) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) throw new TypeError('cwd must be an absolute path');
  if (typeof helperPath !== 'string' || !isAbsolute(helperPath))
    throw new TypeError('helperPath must be an absolute path');
  if (!(shapes instanceof Map)) throw new TypeError('shapes must be a Map');
  if (!Array.isArray(excludePaths) || excludePaths.some((path: any) => typeof path !== 'string'))
    throw new TypeError('excludePaths must be an array of paths');
  const project = realPath(cwd);
  if (!project) throw new Error('cwd must exist');
  const excluded = [...excludePaths, ...packageRoots].map((path: any) => {
    const absolute = resolve(cwd, path);
    return [absolute, realPath(absolute) ?? absolute];
  });
  const helperReal = realPath(helperPath) ?? helperPath;
  const compatibilityReal = realPath(compatibilityEntry);

  return {
    name: 'react-native-weapp-static-islands',
    async transform(this: any, code: any, id: any) {
      if (!isAbsolute(id) || /[?#\0]/.test(id) || !/\.(?:jsx?|tsx?)$/i.test(id) || hasNodeModules(id)) return null;
      const actual = realPath(id);
      if (
        !actual ||
        !containsPath(project, actual) ||
        hasNodeModules(actual) ||
        actual === helperReal ||
        excluded.some(([logical, physical]: any) => containsPath(logical, id) || containsPath(physical, actual))
      )
        return null;
      // No direct import can match without the import keyword and either the
      // literal package name or an escape in its string literal.
      if (!/\bimport\b/.test(code) || (!code.includes('react-native') && !code.includes('\\'))) return null;
      if (/@jsx(?:Runtime|ImportSource)?\b/.test(code)) {
        stats.customJsxFiles = (stats.customJsxFiles ?? 0) + 1;
        return null;
      }
      const lang = /\.tsx$/i.test(id) ? 'tsx' : /\.ts$/i.test(id) ? 'ts' : 'jsx';
      let program: any;
      try {
        program = this.parse(code, { lang, preserveParens: false });
      } catch (error: any) {
        if (error.code === 'PARSE_ERROR') return null;
        throw error;
      }
      const imports = new Map();
      for (const declaration of program.body) {
        if (
          declaration.type !== 'ImportDeclaration' ||
          declaration.source.value !== 'react-native' ||
          declaration.importKind === 'type'
        )
          continue;
        for (const specifier of declaration.specifiers) {
          if (specifier.type !== 'ImportSpecifier' || specifier.importKind === 'type') continue;
          const imported = specifier.imported.name ?? specifier.imported.value;
          if (imported === 'View' || imported === 'Text') imports.set(specifier.local.name, imported.toLowerCase());
        }
      }
      if (!imports.size) return null;
      const binding = await this.resolve('react-native', id);
      if (
        !binding ||
        binding.external ||
        !isAbsolute(binding.id) ||
        !compatibilityReal ||
        realPath(binding.id) !== compatibilityReal
      )
        return null;

      const { scopes, identifiers, hasDirectEval, root } = analyzeScopes(program);
      // An added lexical binding could otherwise become visible to direct eval.
      if (hasDirectEval) {
        stats.directEvalFiles = (stats.directEvalFiles ?? 0) + 1;
        return null;
      }
      let helper = '__rnwStaticIsland';
      while (identifiers.has(helper)) helper += '_';

      const candidates: any[] = [];
      function visit(node: any, parent: any) {
        // TypeScript namespace/enum lowering introduces additional bindings.
        // Do not infer their symbol resolution from a syntax-only AST.
        if (node.type === 'TSModuleDeclaration' || node.type === 'TSEnumDeclaration') return;
        if (node.type === 'JSXElement') {
          const nodes = shapeFor(node, imports, scopes, root);
          if (nodes) {
            const normalized = JSON.stringify({ version: 1, nodes });
            const id = `s${createHash('sha256').update(normalized).digest('hex').slice(0, 16)}`;
            candidates.push({ node, parent, normalized, shape: { version: 1, id, nodes } });
            return;
          }
          const name = node.openingElement.name;
          if (name.type === 'JSXIdentifier' && isImported(name.name, 'view', scopes.get(node), root, imports)) {
            stats.unsupported = (stats.unsupported ?? 0) + 1;
          }
        }
        for (const child of children(node)) visit(child, node);
      }
      visit(program, null);
      if (!candidates.length) return null;

      const pending = new Map();
      for (const candidate of candidates) {
        const { shape, normalized } = candidate;
        const exists = pending.has(shape.id) || shapes.has(shape.id);
        const existing = pending.has(shape.id) ? pending.get(shape.id) : shapes.get(shape.id);
        const existingNormalized =
          existing &&
          Array.isArray(existing.nodes) &&
          JSON.stringify({
            version: existing.version,
            nodes: existing.nodes.map((node: any) => ({ path: node?.path, type: node?.type, slot: node?.slot })),
          });
        if (exists && (!existing || existing.id !== shape.id || existingNormalized !== normalized)) {
          throw new Error(`static island shape hash collision: ${shape.id}`);
        }
        pending.set(shape.id, exists ? existing : shape);
      }

      // Static imports are instantiated in source order. Appending this one
      // preserves the ordering of every original import and re-export, and
      // also leaves hashbangs and directive prologues untouched. The leading
      // semicolon prevents the original final statement from continuing.
      const insertions = [
        { pos: code.length, order: 3, text: `\n;import ${helper} from ${JSON.stringify(helperPath)};\n` },
      ];
      for (const { node, parent, shape } of candidates) {
        const jsxChild =
          (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment') && parent.children.includes(node);
        const jsxAttribute = parent?.type === 'JSXAttribute' && parent.value === node;
        const braces = jsxChild || jsxAttribute;
        insertions.push({ pos: node.start, order: 1, text: `${braces ? '{' : ''}${helper}((` });
        insertions.push({ pos: node.end, order: 2, text: `),${JSON.stringify(shape)})${braces ? '}' : ''}` });
      }
      const result = insertWithMap(code, id, insertions);
      for (const [id, shape] of pending) shapes.set(id, shape);
      stats.candidates = (stats.candidates ?? 0) + candidates.length;
      stats.files = (stats.files ?? 0) + 1;
      return result;
    },
  };
}
