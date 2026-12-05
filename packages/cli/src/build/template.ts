import { hosts, keyedChildrenBuckets, templateDepth } from '@react-native-weapp/host-spec';

function renderChildren(items: any, depth: any, value = 'item') {
  return `<block wx:for="{{${items}}}" wx:key="id"><template is="node${depth}" data="{{node: ${value}}}" /></block>`;
}

function shapeTemplate(shape: any) {
  if (shape.version !== 1 || !/^s[a-f0-9]+$/.test(shape.id)) throw new Error('Invalid static island shape');
  function render(path: any) {
    const item = shape.nodes.find(
      (node: any) =>
        node.path.length === path.length && node.path.every((part: any, index: any) => part === path[index]),
    );
    if (!item || !Number.isInteger(item.slot) || item.slot < 0) throw new Error('Invalid static island shape node');
    const value = `node.slots[${item.slot}]`;
    if (item.type === '#text') return `{{${value}.text}}`;
    if (item.type !== 'view' && item.type !== 'text') throw new Error('Unsupported static island host');
    const { attributes = [], events = [] } = (hosts as Record<string, { attributes?: string[]; events?: string[] }>)[
      item.type
    ];
    const props = attributes.map((name: any) => ` ${name}="{{${value}.attributes['${name}']}}"`).join('');
    const handlers = events.map((event: any) => ` bind${event}="onWeappEvent"`).join('');
    const dataset = events.length ? ` data-node-id="{{${value}.id}}"` : '';
    const children = shape.nodes.filter(
      (child: any) =>
        child.path.length === path.length + 1 && path.every((part: any, index: any) => child.path[index] === part),
    );
    const content = children.map((child: any) => render(child.path)).join('');
    return `<${item.type} id="{{${value}.testID}}" class="{{${value}.cls}}" style="{{${value}.style}}"${props}${dataset}${handlers}>${content}</${item.type}>`;
  }
  return `<template name="${shape.id}">${render([])}</template>`;
}

export function templatesSource(shapes: any = [], keyedChildren = false) {
  const templates = Array.from({ length: templateDepth }, (_: any, depth: any) => {
    const children = depth + 1 < templateDepth ? renderChildren('node.children', depth + 1) : '';
    const keyed =
      keyedChildren && children
        ? renderChildren(
            'node.children',
            depth + 1,
            `node.childRows ? node.childRows[item.id % ${keyedChildrenBuckets}]['n' + item.id] : item`,
          )
        : children;
    const elements = Object.entries(hosts)
      .map(([tag, { attributes = [], events = [] }]: any) => {
        const nativeId = attributes.includes('id');
        const props = attributes
          .filter((name: any) => name !== 'id')
          .map((name: any) => ` ${name}="{{node.attributes['${name}']}}"`)
          .join('');
        const handlers = events.map((event: any) => ` bind${event}="onWeappEvent"`).join('');
        const dataset = `${nativeId ? ' data-testid="{{node.testID}}"' : ''}${events.length ? ' data-node-id="{{node.id}}"' : ''}`;
        let content = ['view', 'text', 'button', 'scroll-view'].includes(tag) ? children : '';
        if (tag === 'view' || tag === 'scroll-view') content = keyed;
        if (tag === 'picker') content = '<view>{{node.attributes.value}}</view>';
        if (depth + 1 === templateDepth && ['view', 'button', 'scroll-view'].includes(tag)) {
          content = '<rn-segment wx:if="{{node.segment}}" segment="{{node.id}}" />';
        } else if (depth + 1 === templateDepth && tag === 'text') {
          content = '{{node.children[0].text}}';
        }
        const id = nativeId ? "{{node.attributes['id'] || node.testID}}" : '{{node.testID}}';
        return `    <${tag} wx:elif="{{node.type === '${tag}'}}" id="${id}" class="{{node.cls}}" style="{{node.style}}"${props}${dataset}${handlers}>${content}</${tag}>`;
      })
      .join('\n');
    const shape = shapes.length
      ? '    <block wx:if="{{node.shape}}"><template is="{{node.shape}}" data="{{node: node}}" /></block>\n'
      : '';
    return `<template name="node${depth}">
  <block wx:if="{{!node.hidden}}">
${shape}    <block wx:${shapes.length ? 'elif' : 'if'}="{{node.type === '#text'}}">{{node.text}}</block>
${elements}
  </block>
</template>`;
  });
  return `${templates.join('\n')}\n${shapes.map(shapeTemplate).join('\n')}${shapes.length ? '\n' : ''}`;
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
