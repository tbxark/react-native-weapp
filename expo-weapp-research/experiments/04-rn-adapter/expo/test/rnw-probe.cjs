const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const patch = process.argv.includes('--patch');
const rnwElement = pathToFileURL(require.resolve('react-native-web/dist/cjs/exports/createElement/index.js')).href;
const patchModule = pathToFileURL(resolve(__dirname, '../../../03-rnw-patch/create-element.ts')).href;
const reactModule = pathToFileURL(require.resolve('react')).href;
let calls = 0;

// Observe the actual React host elements RNW hands to its renderer.
const original = React.createElement;
React.createElement = function (type, props, ...children) {
  if (['div', 'span', 'view', 'text'].includes(type)) {
    console.log(JSON.stringify({ type, className: props?.className, style: props?.style }));
  }
  return original(type, props, ...children);
};

const hooks = patch ? registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === patchModule && specifier === 'react') {
      return { url: reactModule, shortCircuit: true };
    }
    const resolution = next(specifier, context);
    if (resolution.url !== rnwElement) return resolution;
    calls++;
    return { url: patchModule, shortCircuit: true };
  },
}) : undefined;
try {
  const rnw = require('react-native-web');
  const style = rnw.StyleSheet.create({ box: { padding: 16 } });
  function Counter() {
    const [count, setCount] = React.useState(0);
    return original(rnw.View, { style: [{ marginTop: 5 }, style.box] },
      original(rnw.Text, null, 'Count: ', count),
      original(rnw.Pressable, { onPress: () => setCount(count + 1) }, original(rnw.Text, null, 'Increment')),
    );
  }
  const html = renderToStaticMarkup(original(Counter));
  console.log(html);
  if (patch) {
    assert.ok(calls > 0);
    assert.match(html, /^<view/);
    assert.doesNotMatch(html, /padding:16px/);
  } else {
    assert.match(html, /^<div/);
    assert.match(html, /class="[^"]+"/);
    assert.match(html, /margin-top:5px/);
    assert.match(rnw.StyleSheet.getSheet().textContent, /padding:16px/);
  }
} finally {
  React.createElement = original;
  hooks?.deregister();
}
