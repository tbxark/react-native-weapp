import { hosts, templateDepth } from './host.js';

function renderChildren(items, depth) {
  return `<block wx:for="{{${items}}}" wx:key="id"><template is="node${depth}" data="{{node: item}}" /></block>`;
}

export function templatesSource() {
  const templates = Array.from({ length: templateDepth }, (_, depth) => {
    const children = depth + 1 < templateDepth ? renderChildren('node.children', depth + 1) : '';
    const elements = Object.entries(hosts).map(([tag, { attributes = [], events = [] }]) => {
      const props = attributes.map((name) => ` ${name}="{{node.attributes['${name}']}}"`).join('');
      const handlers = events.map((event) => ` bind${event}="onWeappEvent"`).join('');
      const dataset = events.length ? ' data-node-id="{{node.id}}"' : '';
      let content = ['view', 'text', 'button', 'scroll-view'].includes(tag) ? children : '';
      if (depth + 1 === templateDepth && ['view', 'button', 'scroll-view'].includes(tag)) {
        content = '<rn-segment wx:if="{{node.segment}}" segment="{{node.id}}" />';
      } else if (depth + 1 === templateDepth && tag === 'text') {
        content = '{{node.children[0].text}}';
      }
      return `    <${tag} wx:elif="{{node.type === '${tag}'}}" id="{{node.testID}}" class="{{node.cls}}" style="{{node.style}}"${props}${dataset}${handlers}>${content}</${tag}>`;
    }).join('\n');
    return `<template name="node${depth}">
  <block wx:if="{{!node.hidden}}">
    <block wx:if="{{node.type === '#text'}}">{{node.text}}</block>
${elements}
  </block>
</template>`;
  });
  return `${templates.join('\n')}\n`;
}

export function entrySource() {
  return `<import src="/templates/node.wxml" />\n<view class="rnw-root">${renderChildren('tree', 0)}</view>\n`;
}

// Segment components must not wrap their tree in `.rnw-root`: the wrapper is a
// viewport-height flex/overflow-hidden box, but virtualHost segment hosts have no
// box of their own, so percentage heights inside would collapse or clip content.
export function segmentEntrySource() {
  return `<import src="/templates/node.wxml" />\n${renderChildren('tree', 0)}\n`;
}

export function pageTemplate() {
  return `${templatesSource()}${renderChildren('tree', 0)}\n`;
}
