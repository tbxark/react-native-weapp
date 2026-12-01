import { hosts, templateDepth } from './host.js';

function renderChildren(items, depth) {
  return `<block wx:for="{{${items}}}" wx:key="id"><template is="node${depth}" data="{{node: item}}" /></block>`;
}

export function pageTemplate() {
  const templates = Array.from({ length: templateDepth }, (_, depth) => {
    const children = depth + 1 < templateDepth ? renderChildren('node.children', depth + 1) : '';
    const elements = Object.entries(hosts).map(([tag, { attributes = [], events = [] }]) => {
      const props = attributes.map((name) => ` ${name}="{{node.attributes['${name}']}}"`).join('');
      const handlers = events.map((event) => ` bind${event}="onWeappEvent"`).join('');
      const dataset = events.length ? ' data-node-id="{{node.id}}"' : '';
      const content = ['view', 'text', 'button', 'scroll-view'].includes(tag) ? children : '';
      return `    <${tag} wx:elif="{{node.type === '${tag}'}}" id="{{node.testID}}" style="{{node.style}}"${props}${dataset}${handlers}>${content}</${tag}>`;
    }).join('\n');
    return `<template name="node${depth}">
  <block wx:if="{{!node.hidden}}">
    <block wx:if="{{node.type === '#text'}}">{{node.text}}</block>
${elements}
  </block>
</template>`;
  });
  return `${templates.join('\n')}\n${renderChildren('tree', 0)}\n`;
}
