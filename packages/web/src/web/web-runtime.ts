import { createElement } from 'react';
import { mountDom } from './web.js';

const MAX_STACK = 10;

function readHash(pages: any, fallback: any) {
  const hash = globalThis.location.hash.replace(/^#/, '').replace(/^\//, '');
  const separator = hash.indexOf('?');
  const path = separator < 0 ? hash : hash.slice(0, separator);
  const search = separator < 0 ? '' : hash.slice(separator + 1);
  const route = Object.prototype.hasOwnProperty.call(pages, path) ? path : fallback;
  const query = Object.fromEntries(new URLSearchParams(search));
  return { route, query, key: `${route}?${search}` };
}

export function start(pages: any, fallback: any = Object.keys(pages)[0]) {
  const container = globalThis.document.getElementById('root')!;
  const stack: { key: string; el: HTMLElement; handle: any }[] = [];
  let renderedHash: any;
  const render = (mode: 'auto' | 'push' | 'replace' | 'pop' = 'auto') => {
    const { route, query, key } = readHash(pages, fallback);
    renderedHash = globalThis.location.hash;
    if (mode === 'replace' && stack.length) {
      stack.pop()!.handle.unmount();
    } else if (mode === 'auto' || mode === 'pop') {
      let existingIndex = -1;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].key === key) {
          existingIndex = i;
          break;
        }
      }
      if (existingIndex >= 0) {
        while (stack.length - 1 > existingIndex) {
          stack.pop()!.handle.unmount();
        }
        container.replaceChildren(stack[existingIndex].el);
        return;
      }
    }
    const el = globalThis.document.createElement('div');
    el.style.height = '100%';
    const handle = mountDom(createElement(pages[route], { query }), el);
    stack.push({ key, el, handle });
    while (stack.length > MAX_STACK) {
      stack.shift()!.handle.unmount();
    }
    container.replaceChildren(el);
  };
  globalThis.addEventListener('hashchange', () => {
    if (globalThis.location.hash !== renderedHash) render('pop');
  });
  (globalThis as any).__RN_WEAPP__ = {
    navigate(route: any, options?: { mode?: 'auto' | 'push' | 'replace' | 'pop' }) {
      const hash = `#/${route}`;
      if (globalThis.location.hash !== hash) globalThis.location.hash = hash;
      render(options?.mode ?? 'auto');
    },
  };
  render();
}
