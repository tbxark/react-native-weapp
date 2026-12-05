import { createElement } from 'react';
import { VideoElementContext } from '@react-native-weapp/runtime/runtime/page-context';
import { hosts } from '@react-native-weapp/host-spec';
import { mount } from '@react-native-weapp/runtime/runtime/renderer';

const tags: Record<string, string> = {
  view: 'div',
  text: 'span',
  image: 'img',
  input: 'input',
  textarea: 'textarea',
  switch: 'input',
  picker: 'input',
  button: 'button',
  camera: 'div',
  map: 'div',
  video: 'video',
  'web-view': 'div',
  progress: 'progress',
  'root-portal': 'div',
  'scroll-view': 'div',
};
const objectFit: Record<string, string> = {
  aspectFill: 'cover',
  aspectFit: 'contain',
  scaleToFill: 'fill',
  center: 'none',
};
const voidTags = new Set(['img', 'input']);
const pressTypes = new Set(['tap', 'longpress', 'touchstart', 'touchend', 'touchcancel']);
const stylesheet =
  'div,span,img,input,textarea,button,progress{box-sizing:border-box}html,body,#root{height:100%;margin:0}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:14px}button{font:inherit}button[data-weapp-open-type]::after{display:block;content:"微信能力仅在小程序中可用";font-size:12px;font-weight:normal}input,textarea{font:inherit;margin:0}.rnw-view{display:flex;flex-direction:column;flex-shrink:0;min-height:0;min-width:0;position:relative}.rnw-scroll{display:flex;flex-direction:column;flex-grow:1;flex-shrink:1;min-height:0;min-width:0;position:relative}.rnw-pe-none,.rnw-pe-none *{pointer-events:none!important}.rnw-box-none *{pointer-events:auto}.rnw-box-only *{pointer-events:none!important}@keyframes rn-weapp-spin{to{transform:rotate(360deg)}}span{display:inline}';

function escapeText(value: any) {
  return String(value).replace(
    /[&<>]/g,
    (char: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' } as Record<string, string>)[char],
  );
}

function escapeAttribute(value: any) {
  return escapeText(value).replace(/"/g, '&quot;');
}

function css(base: any, extra: any) {
  return [base, extra].filter(Boolean).join(';');
}

function inputType(attributes: any) {
  if (attributes.password) return 'password';
  if (attributes.type === 'nickname') return 'text';
  return attributes.type === 'digit' || attributes.type === 'number' ? 'number' : attributes.type || 'text';
}

function describe(node: any, assetBase: any) {
  const attributes = node.attributes ?? {};
  const tag = tags[node.type] ?? 'div';
  const attrs: Record<string, any> = {};
  let style = node.style || '';
  let content: any;
  if (node.type === 'text') {
    if (attributes['user-select'] || attributes.selectable) style = css(style, 'user-select:text');
    if (attributes['max-lines'] > 0) {
      style = css(
        style,
        `display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${attributes['max-lines']};overflow:hidden`,
      );
    }
  } else if (node.type === 'image') {
    const src = attributes.src ?? '';
    attrs.src = src.startsWith('/') ? `${assetBase}${src}` : src;
    const fit = objectFit[attributes.mode];
    if (fit) style = css(style, `object-fit:${fit}${fit === 'none' ? ';object-position:center' : ''}`);
    if (attributes['lazy-load']) attrs.loading = 'lazy';
  } else if (node.type === 'input') {
    if (attributes.value != null) attrs.value = attributes.value;
    if (attributes.placeholder) attrs.placeholder = attributes.placeholder;
    if (attributes.disabled) attrs.disabled = true;
    if (attributes.maxlength != null && attributes.maxlength !== -1) attrs.maxlength = attributes.maxlength;
    attrs.type = inputType(attributes);
    if (attributes['confirm-type']) attrs.enterkeyhint = attributes['confirm-type'];
    if (attributes['cursor-color']) style = css(style, `caret-color:${attributes['cursor-color']}`);
  } else if (node.type === 'textarea') {
    content = attributes.value ?? '';
    if (attributes.placeholder) attrs.placeholder = attributes.placeholder;
    if (attributes.disabled) attrs.disabled = true;
    if (attributes.maxlength != null && attributes.maxlength !== -1) attrs.maxlength = attributes.maxlength;
    if (attributes['confirm-type']) attrs.enterkeyhint = attributes['confirm-type'];
    if (attributes['cursor-color']) style = css(style, `caret-color:${attributes['cursor-color']}`);
  } else if (node.type === 'switch') {
    attrs.type = 'checkbox';
    attrs.role = 'switch';
    if (attributes.checked) attrs.checked = true;
    if (attributes.disabled) attrs.disabled = true;
    if (attributes.color) style = css(style, `accent-color:${attributes.color}`);
  } else if (node.type === 'picker') {
    attrs.type = attributes.mode;
    attrs.value = attributes.value;
    attrs.min = attributes.start;
    attrs.max = attributes.end;
    attrs.disabled = attributes.disabled;
  } else if (node.type === 'button') {
    if (attributes.disabled) attrs.disabled = true;
    if (attributes['open-type']) {
      attrs['data-weapp-open-type'] = attributes['open-type'];
      attrs.title = `微信能力 ${attributes['open-type']} 在 Web 预览不可用；普通点击不代表授权成功。`;
      attrs['aria-description'] = attrs.title;
    }
  } else if (node.type === 'camera') {
    attrs.role = 'note';
    attrs['data-weapp-camera'] = true;
    content = '微信相机在 Web 预览不可用';
  } else if (node.type === 'map' || node.type === 'web-view') {
    attrs.role = 'note';
    attrs[node.type === 'map' ? 'data-weapp-map' : 'data-weapp-web-view'] = true;
    content = node.type === 'map' ? '微信地图在 Web 预览不可用' : '微信网页容器在 Web 预览不可用';
  } else if (node.type === 'video') {
    if (attributes.id) attrs.id = attributes.id;
    if (attributes.src) attrs.src = attributes.src.startsWith('/') ? `${assetBase}${attributes.src}` : attributes.src;
    attrs.controls = attributes.controls ?? true;
    attrs.autoplay = attributes.autoplay ?? false;
    attrs.loop = attributes.loop ?? false;
    attrs.muted = attributes.muted ?? false;
    attrs.playsinline = true;
    attrs.disablepictureinpicture = true;
    attrs.controlslist = `nodownload noremoteplayback${attributes['show-fullscreen-btn'] === false ? ' nofullscreen' : ''}`;
    if (attributes.poster)
      attrs.poster = attributes.poster.startsWith('/') ? `${assetBase}${attributes.poster}` : attributes.poster;
    style = css(
      style,
      `object-fit:${['contain', 'cover', 'fill'].includes(attributes['object-fit']) ? attributes['object-fit'] : 'contain'}`,
    );
  } else if (node.type === 'progress') {
    attrs.max = 100;
    attrs.value = attributes.percent ?? 0;
  } else if (node.type === 'root-portal') {
    style = css(style, 'display:contents');
  } else if (node.type === 'scroll-view') {
    const x = Boolean(attributes['scroll-x']);
    const y = Boolean(attributes['scroll-y']);
    style = css(style, `overflow-x:${x ? 'auto' : 'hidden'};overflow-y:${y ? 'auto' : 'hidden'}`);
  } else if (!Object.prototype.hasOwnProperty.call(tags, node.type)) {
    attrs.role = 'note';
    attrs['data-weapp-custom-component'] = node.type;
    content = `微信自定义组件 ${node.type} 在 Web 预览不可用`;
  }
  return { tag, attrs, style, content };
}

function htmlAttributes(attrs: any) {
  return Object.entries(attrs)
    .map(([name, value]: any) => {
      if (value == null || value === false) return '';
      if (value === true) return ` ${name}`;
      return ` ${name}="${escapeAttribute(value)}"`;
    })
    .join('');
}

function effectiveChildren(node: any, segments: any) {
  return node.segment ? (segments?.get(node.id) ?? []) : (node.children ?? []);
}

function renderNode(node: any, assetBase: any, segments: any) {
  if (node.hidden) return '';
  if (node.type === '#text') return escapeText(node.text ?? '');
  const { tag, attrs, style, content } = describe(node, assetBase);
  const all: Record<string, any> = { ...attrs };
  if (style) all.style = style;
  if (node.cls) all.class = node.cls;
  if (node.testID) all['data-testid'] = node.testID;
  const open = `<${tag}${htmlAttributes(all)}>`;
  if (voidTags.has(tag)) return open;
  return `${open}${
    content == null
      ? effectiveChildren(node, segments)
          .map((child: any) => renderNode(child, assetBase, segments))
          .join('')
      : escapeText(content)
  }</${tag}>`;
}

export function renderToHTML(tree: any, { assetBase = '', segments }: any = {}) {
  return tree.map((node: any) => renderNode(node, assetBase, segments)).join('');
}

function injectStyle(document: any) {
  if (document.head.querySelector('style[data-react-native-weapp]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-react-native-weapp', '');
  style.textContent = stylesheet;
  document.head.append(style);
}

export function mountDom(element: any, container: any, { document = globalThis.document, assetBase = '' }: any = {}) {
  if (!document) throw new Error('mountDom requires a document.');
  injectStyle(document);
  const byId = new Map();
  const pointers = new Map();
  const defaultPointer = Symbol('default pointer');
  let seen = new Set();

  function markSeen(node: any, segments: any) {
    seen.add(node.id);
    for (const child of effectiveChildren(node, segments)) markSeen(child, segments);
  }

  function createNode(node: any) {
    if (node.type === '#text') return document.createTextNode(node.text);
    return document.createElement(describe(node, assetBase).tag);
  }

  function sync(node: any, el: any, previous: any) {
    if (node.type === '#text') {
      const nextText = node.text ?? '';
      if (el.data !== nextText) el.data = nextText;
      return;
    }
    const { attrs, style } = describe(node, assetBase);
    if (el.style.cssText !== style) el.style.cssText = style;
    if (node.cls) el.setAttribute('class', node.cls);
    else el.removeAttribute('class');
    if (node.testID) el.setAttribute('data-testid', node.testID);
    else el.removeAttribute('data-testid');
    if (hosts[node.type]?.events?.length && node.type !== 'map' && node.type !== 'web-view')
      el.setAttribute('data-node-id', String(node.id));
    else el.removeAttribute('data-node-id');
    const old = el.__rnWeappAttrs ?? new Set();
    const next = new Set(Object.keys(attrs));
    for (const name of old) if (!next.has(name)) el.removeAttribute(name);
    for (const [name, value] of Object.entries(attrs)) {
      if (value == null || value === false) el.removeAttribute(name);
      else if (node.type !== 'video' || el.getAttribute(name) !== (value === true ? '' : String(value)))
        el.setAttribute(name, value === true ? '' : String(value));
    }
    el.__rnWeappAttrs = next;

    const attributes = node.attributes ?? {};
    const before = previous?.attributes ?? {};
    if ((node.type === 'input' || node.type === 'textarea' || node.type === 'picker') && attributes.value != null) {
      const value = String(attributes.value);
      if (el.value !== value) el.value = value;
    }
    if (node.type === 'switch') el.checked = Boolean(attributes.checked);
    if (node.type === 'video') el.muted = Boolean(attributes.muted);
    if (node.type === 'scroll-view') {
      if (attributes['scroll-top'] !== before['scroll-top']) el.scrollTop = Number(attributes['scroll-top'] ?? 0);
      if (attributes['scroll-left'] !== before['scroll-left']) el.scrollLeft = Number(attributes['scroll-left'] ?? 0);
    }
    const focused = attributes.focus === true;
    if (focused !== (before.focus === true)) {
      // Focus events can update React state, and a newly created input is not yet attached.
      queueMicrotask(() => {
        const current = byId.get(node.id);
        if (current?.el !== el || (current.node.attributes?.focus === true) !== focused || !container.contains(el))
          return;
        if (focused) el.focus();
        else el.blur();
      });
    }
  }

  function update(node: any, segments: any) {
    if (node.hidden) return null;
    const children = effectiveChildren(node, segments);
    const segmentChildren = node.segment ? children : undefined;
    const record = byId.get(node.id);
    if (record?.node === node && record.segmentChildren === segmentChildren) {
      markSeen(node, segments);
      return record.el;
    }
    const el = record?.el ?? createNode(node);
    el.__rnWeappId = node.id;
    seen.add(node.id);
    sync(node, el, record?.node);
    byId.set(node.id, { el, node, segmentChildren });
    if (node.type === 'camera' || node.type === 'map' || node.type === 'web-view')
      el.textContent = describe(node, assetBase).content;
    else if (node.type !== '#text') reconcile(el, children, segments);
    return el;
  }

  function reconcile(parent: any, children: any, segments: any) {
    const elements = children.map((child: any) => update(child, segments)).filter(Boolean);
    const expected = new Set(elements);
    elements.forEach((el: any, index: any) => {
      const current = parent.childNodes[index];
      if (current !== el) parent.insertBefore(el, current ?? null);
    });
    for (const child of [...parent.childNodes]) {
      if (!expected.has(child)) child.remove();
    }
  }

  let measureQueued = false;
  const win = document.defaultView ?? globalThis.window;

  function rectOf(el: any) {
    return {
      left: el.offsetLeft ?? 0,
      top: el.offsetTop ?? 0,
      width: el.offsetWidth ?? 0,
      height: el.offsetHeight ?? 0,
    };
  }

  function reportElement(id: any) {
    const el = byId.get(id)?.el;
    if (el) root.layout.report(id, rectOf(el));
  }

  function measurePending() {
    measureQueued = false;
    if (!root) return;
    for (const item of root.layout.pending()) reportElement(item.id);
  }

  function queueMeasure() {
    if (measureQueued) return;
    measureQueued = true;
    queueMicrotask(measurePending);
  }

  let root: any;
  root = mount(
    createElement(VideoElementContext.Provider, { value: (id: number) => byId.get(id)?.el }, element),
    (tree: any, segments: any) => {
      seen = new Set();
      reconcile(container, tree, segments);
      for (const [id, record] of byId) {
        if (!seen.has(id)) {
          if (record.node.type === 'video') {
            if (!record.el.paused) record.el.pause();
            record.el.removeAttribute('src');
            if (record.el.readyState > 0) record.el.load();
          }
          record.el.remove();
          byId.delete(id);
        }
      }
      for (const [id, items] of pointers) {
        if (!items.some(isLive)) pointers.delete(id);
      }
      syncObservers();
      queueMeasure();
    },
  );

  let observer: any;
  const observed = new Map();
  function syncObservers() {
    if (!root || typeof globalThis.ResizeObserver !== 'function') return;
    observer ??= new globalThis.ResizeObserver((entries: any) => {
      for (const entry of entries) reportElement(Number(entry.target.__rnWeappId));
    });
    const wanted = new Map();
    for (const item of root.layout.all()) {
      const el = byId.get(item.id)?.el;
      if (el) wanted.set(item.id, el);
    }
    for (const [id, el] of observed) {
      if (!wanted.has(id)) {
        observer.unobserve(el);
        observed.delete(id);
      }
    }
    for (const [id, el] of wanted) {
      if (!observed.has(id)) {
        observer.observe(el);
        observed.set(id, el);
      }
    }
  }

  const onResize = () => {
    for (const item of root?.layout.all() ?? []) reportElement(item.id);
  };
  win?.addEventListener?.('resize', onResize);
  syncObservers();
  queueMeasure();

  function chain(target: any) {
    const start = target?.nodeType === 1 ? target : target?.parentElement;
    const items: any[] = [];
    for (
      let el = start?.closest?.('[data-node-id]');
      el && container.contains(el);
      el = el.parentElement?.closest?.('[data-node-id]')
    ) {
      items.push(el);
    }
    return items;
  }

  function isLive(el: any) {
    return container.contains(el) && byId.get(Number(el.dataset.nodeId))?.el === el;
  }

  function send(
    target: any,
    type: any,
    native: any,
    detail: any = {},
    bubble: any = pressTypes.has(type),
    items: any = chain(target),
  ) {
    if (!items.length) return;
    const x = native.clientX ?? 0;
    const y = native.clientY ?? 0;
    const identifier = native.pointerId;
    const base = {
      type,
      timeStamp: native.timeStamp,
      detail,
      changedTouches: [{ pageX: x, pageY: y, ...(Number.isFinite(identifier) && identifier >= 0 && { identifier }) }],
      target: { dataset: { nodeId: String(items[0].dataset.nodeId) } },
    };
    for (const el of bubble ? items : items.slice(0, 1)) {
      if (!isLive(el)) continue;
      const id = el.dataset.nodeId;
      const event = { ...base, currentTarget: { dataset: { nodeId: String(id) } } };
      const result = root.dispatch(id, event);
      if (type === 'input' && typeof result === 'string') el.value = result;
    }
  }

  const listeners: any[] = [];
  const on = (type: any, listener: any, options?: any) => {
    container.addEventListener(type, listener, options);
    listeners.push([type, listener, options]);
  };
  // Long presses are detected centrally in the renderer's dispatch: the dom only
  // forwards raw press lifecycle events (also keeps parity with the WeChat backend).
  on('click', (event: any) => {
    send(event.target, 'tap', event, { x: event.clientX ?? 0, y: event.clientY ?? 0 });
  });
  on('pointerdown', (event: any) => {
    const id = event.pointerId ?? defaultPointer;
    const previous = pointers.get(id);
    if (previous) send(null, 'touchcancel', event, {}, true, previous);
    const items = chain(event.target);
    if (!items.length) return;
    pointers.set(id, items);
    send(event.target, 'touchstart', event, { x: event.clientX ?? 0, y: event.clientY ?? 0 }, true, items);
  });
  // Capture on the document so release outside the container, CSS pointerEvents
  // changes, and lost pointer capture still end the original press path.
  const endPointer = (event: any) => {
    const id = event.pointerId ?? defaultPointer;
    const items = pointers.get(id);
    if (!items) return;
    pointers.delete(id);
    const type = event.type === 'pointerup' ? 'touchend' : 'touchcancel';
    send(null, type, event, { x: event.clientX ?? 0, y: event.clientY ?? 0 }, true, items);
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    document.addEventListener(type, endPointer, true);
    // A mounted container may itself be detached from the document.
    on(type, endPointer, true);
  }
  on('input', (event: any) => send(event.target, 'input', event, { value: event.target?.value ?? '' }, false));
  on('focusin', (event: any) => send(event.target, 'focus', event, { value: event.target?.value ?? '' }, false));
  on('focusout', (event: any) => send(event.target, 'blur', event, { value: event.target?.value ?? '' }, false));
  on('keydown', (event: any) => {
    const host = chain(event.target)[0];
    const node = byId.get(Number(host?.dataset.nodeId))?.node;
    if (event.key === 'Enter' && node?.type === 'input')
      send(event.target, 'confirm', event, { value: event.target?.value ?? '' }, false);
  });
  on('change', (event: any) => {
    const el = event.target;
    const id = el?.__rnWeappId;
    const type = byId.get(id)?.node.type;
    if (type !== 'switch' && type !== 'picker') return;
    send(el, 'change', event, { value: type === 'switch' ? el.checked : el.value }, false);
    // The DOM changes first. Restore the value React has committed.
    const current = byId.get(id);
    if (current?.el !== el) return;
    if (type === 'switch') el.checked = Boolean(current.node.attributes?.checked);
    else el.value = current.node.attributes?.value ?? '';
  });
  const nearEnd = new Set();
  on(
    'scroll',
    (event: any) => {
      const host = chain(event.target)[0];
      const record = byId.get(Number(host?.dataset.nodeId));
      if (record?.node.type !== 'scroll-view') return;
      const detail = {
        scrollLeft: event.target.scrollLeft,
        scrollTop: event.target.scrollTop,
        scrollWidth: event.target.scrollWidth,
        scrollHeight: event.target.scrollHeight,
      };
      send(event.target, 'scroll', event, detail, false);
      const horizontal = Boolean(record.node.attributes?.['scroll-x']);
      const distance = horizontal
        ? event.target.scrollWidth - event.target.scrollLeft - event.target.clientWidth
        : event.target.scrollHeight - event.target.scrollTop - event.target.clientHeight;
      const threshold = Number(record.node.attributes?.['lower-threshold'] ?? 50);
      const id = String(host.dataset.nodeId);
      if (distance <= threshold) {
        if (!nearEnd.has(id)) {
          nearEnd.add(id);
          send(event.target, 'scrolltolower', event, {}, false);
        }
      } else {
        nearEnd.delete(id);
      }
    },
    true,
  );
  on(
    'load',
    (event: any) => {
      if (event.target?.tagName === 'IMG') {
        send(
          event.target,
          'load',
          event,
          {
            width: event.target.naturalWidth || event.target.width || 0,
            height: event.target.naturalHeight || event.target.height || 0,
          },
          false,
        );
      }
    },
    true,
  );
  on(
    'error',
    (event: any) => {
      if (event.target?.tagName === 'IMG') send(event.target, 'error', event, { errMsg: 'Image load failed' }, false);
    },
    true,
  );
  for (const type of ['loadedmetadata', 'play', 'pause', 'ended', 'timeupdate', 'waiting', 'error', 'seeked']) {
    on(
      type,
      (event: any) => {
        const el = event.target;
        if (el?.tagName !== 'VIDEO') return;
        if (type === 'loadedmetadata') {
          const initial = byId.get(el.__rnWeappId)?.node.attributes?.['initial-time'];
          if (Number.isFinite(initial) && initial >= 0) el.currentTime = initial;
        }
        const detail =
          type === 'loadedmetadata'
            ? { width: el.videoWidth, height: el.videoHeight, duration: el.duration }
            : type === 'timeupdate'
              ? { currentTime: el.currentTime, duration: el.duration }
              : type === 'seeked'
                ? { position: el.currentTime }
                : type === 'error'
                  ? { errMsg: el.error?.message ?? 'Video playback failed', code: el.error?.code }
                  : {};
        send(el, type === 'seeked' ? 'seekcomplete' : type, event, detail, false);
      },
      true,
    );
  }
  const onFullscreen = (event: any) => {
    for (const { el, node } of byId.values()) {
      if (node.type !== 'video') continue;
      const fullScreen = document.fullscreenElement === el;
      if (fullScreen === Boolean(el.__rnWeappFullscreen)) continue;
      el.__rnWeappFullscreen = fullScreen;
      send(el, 'fullscreenchange', event, { fullScreen }, false);
    }
  };
  document.addEventListener('fullscreenchange', onFullscreen);

  return {
    unmount() {
      win?.removeEventListener?.('resize', onResize);
      document.removeEventListener('fullscreenchange', onFullscreen);
      for (const { el, node } of byId.values()) {
        if (node.type !== 'video') continue;
        if (!el.paused) el.pause();
        el.removeAttribute('src');
        if (el.readyState > 0) el.load();
      }
      observer?.disconnect();
      for (const [type, listener, options] of listeners) container.removeEventListener(type, listener, options);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
        document.removeEventListener(type, endPointer, true);
      pointers.clear();
      root.unmount();
      container.replaceChildren();
      byId.clear();
    },
  };
}
