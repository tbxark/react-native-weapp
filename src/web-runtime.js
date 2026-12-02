import { createElement } from 'react';
import { mountDom } from './web.js';

function readHash(pages, fallback) {
  const hash = globalThis.location.hash.replace(/^#/, '').replace(/^\//, '');
  const separator = hash.indexOf('?');
  const path = separator < 0 ? hash : hash.slice(0, separator);
  const search = separator < 0 ? '' : hash.slice(separator + 1);
  const route = Object.prototype.hasOwnProperty.call(pages, path) ? path : fallback;
  const query = Object.fromEntries(new URLSearchParams(search));
  return { route, query };
}

export function start(pages, fallback = Object.keys(pages)[0]) {
  const container = globalThis.document.getElementById('root');
  let current;
  let renderedHash;
  const render = () => {
    current?.unmount();
    const { route, query } = readHash(pages, fallback);
    renderedHash = globalThis.location.hash;
    current = mountDom(createElement(pages[route], { query }), container);
  };
  globalThis.addEventListener('hashchange', () => {
    if (globalThis.location.hash !== renderedHash) render();
  });
  globalThis.__RN_WEAPP__ = {
    navigate(route) {
      const hash = `#/${route}`;
      if (globalThis.location.hash !== hash) globalThis.location.hash = hash;
      render();
    },
  };
  render();
}
