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

const wxsAnimTags = new Set(['view', 'text', 'image', 'scroll-view']);

export function animWxsSource() {
  return `function cubicBezier(x1, y1, x2, y2, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  var t = x;
  for (var i = 0; i < 8; i++) {
    var err = (((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t + 3 * x1) * t - x;
    var slope = (3 * (1 - 3 * x2 + 3 * x1) * t + 2 * (3 * x2 - 6 * x1)) * t + 3 * x1;
    if (Math.abs(err) < 0.000001 || Math.abs(slope) < 0.000001) break;
    t -= err / slope;
  }
  t = Math.max(0, Math.min(1, t));
  return (((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t + 3 * y1) * t;
}

function bounceOut(t) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) { t -= 1.5 / 2.75; return 7.5625 * t * t + 0.75; }
  if (t < 2.5 / 2.75) { t -= 2.25 / 2.75; return 7.5625 * t * t + 0.9375; }
  t -= 2.625 / 2.75;
  return 7.5625 * t * t + 0.984375;
}

function baseEasing(desc, t) {
  if (!desc || desc.name === 'linear') return t;
  if (desc.name === 'ease') return cubicBezier(0.42, 0, 1, 1, t);
  if (desc.name === 'quad') return t * t;
  if (desc.name === 'cubic') return t * t * t;
  if (desc.name === 'poly') return Math.pow(t, desc.n || 1);
  if (desc.name === 'sin') return 1 - Math.cos((t * Math.PI) / 2);
  if (desc.name === 'circle') return 1 - Math.sqrt(1 - t * t);
  if (desc.name === 'exp') return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
  if (desc.name === 'bounce') return bounceOut(t);
  if (desc.name === 'back') { var s = desc.s != null ? desc.s : 1.70158; return t * t * ((s + 1) * t - s); }
  if (desc.name === 'elastic') {
    if (t === 0 || t === 1) return t;
    var b = desc.bounciness != null ? desc.bounciness : 1;
    return -Math.pow(2, 10 * (t - 1)) * Math.cos(((t - 1 - 0.075 / b) * (2 * Math.PI)) / 0.3);
  }
  if (desc.name === 'bezier') return cubicBezier(desc.x1, desc.y1, desc.x2, desc.y2, t);
  return t;
}

function applyEasing(desc, t) {
  if (!desc || !desc.mode || desc.mode === 'in') return baseEasing(desc, t);
  if (desc.mode === 'out') return 1 - baseEasing(desc, 1 - t);
  return t < 0.5 ? baseEasing(desc, t * 2) / 2 : 1 - baseEasing(desc, (1 - t) * 2) / 2;
}

function interpolateNum(input, inputRange, outputRange, left, right) {
  var first = inputRange[0];
  var last = inputRange[inputRange.length - 1];
  if (input < first) {
    if (left === 'clamp') input = first;
    else if (left === 'identity') return input;
  }
  if (input > last) {
    if (right === 'clamp') input = last;
    else if (right === 'identity') return input;
  }
  var idx = inputRange.length - 2;
  for (var i = 0; i < inputRange.length - 1; i++) {
    if (input <= inputRange[i + 1]) { idx = i; break; }
  }
  var s = inputRange[idx];
  var e = inputRange[idx + 1];
  var p = e === s ? 1 : (input - s) / (e - s);
  return outputRange[idx] + (outputRange[idx + 1] - outputRange[idx]) * p;
}

function evalBindingValue(val, b) {
  var v = b.inputRange ? interpolateNum(val, b.inputRange, b.outputRange, b.extrapolateLeft, b.extrapolateRight) : val;
  return b.offset ? v + b.offset : v;
}

function buildStyle(val, bindings) {
  var style = {};
  var transforms = [];
  for (var i = 0; i < bindings.length; i++) {
    var b = bindings[i];
    if (b.prop === 'opacity') {
      style.opacity = evalBindingValue(val, b);
    } else if (b.prop === 'transform') {
      var num = evalBindingValue(val, b);
      var arg = b.unit ? (b.ratio ? Math.round(num * b.ratio * 1000) / 1000 + b.unit : num + b.unit) : num;
      transforms.push(b.fn + '(' + arg + ')');
    }
  }
  if (transforms.length) style.transform = transforms.join(' ');
  return style;
}

function onAnim(newVal, oldVal, ownerInstance, instance) {
  var state = instance.getState();
  if (!newVal) {
    state.activeId = 0;
    return;
  }
  if (state.activeId === newVal.id) return;
  state.activeId = newVal.id;
  var startTime = getDate().getTime();
  var lastTime = startTime;
  var pos = newVal.from;
  var vel = newVal.spring ? newVal.spring.velocity : 0;
  function step() {
    if (state.activeId !== newVal.id) return;
    var now = getDate().getTime();
    var elapsed = now - startTime - (newVal.delay || 0);
    var finished = false;
    var current = pos;
    if (elapsed >= 0) {
      if (newVal.kind === 'timing') {
        var progress = newVal.duration <= 0 ? 1 : Math.min(1, elapsed / newVal.duration);
        current = newVal.from + (newVal.toValue - newVal.from) * applyEasing(newVal.easing, progress);
        finished = progress >= 1;
      } else if (newVal.kind === 'spring') {
        var sp = newVal.spring;
        var dt = Math.min(0.064, Math.max(0.001, (now - lastTime) / 1000));
        var steps = Math.max(1, Math.ceil(dt / 0.008));
        var subDt = dt / steps;
        for (var k = 0; k < steps; k++) {
          var force = -sp.stiffness * (pos - newVal.toValue) - sp.damping * vel;
          vel += (force / sp.mass) * subDt;
          pos += vel * subDt;
        }
        if (sp.overshootClamping) {
          var forward = newVal.toValue >= newVal.from;
          if ((forward && pos > newVal.toValue) || (!forward && pos < newVal.toValue)) {
            pos = newVal.toValue;
            vel = 0;
          }
        }
        current = pos;
        finished = Math.abs(pos - newVal.toValue) <= sp.restDisplacementThreshold && Math.abs(vel) <= sp.restSpeedThreshold;
      } else if (newVal.kind === 'decay') {
        var dc = newVal.decay;
        current = newVal.from + (dc.velocity * (1 - Math.pow(dc.deceleration, elapsed))) / (1 - dc.deceleration);
        finished = Math.abs(dc.velocity * Math.pow(dc.deceleration, elapsed)) < 0.1;
      }
    }
    lastTime = now;
    instance.setStyle(buildStyle(current, newVal.bindings));
    if (finished) {
      state.activeId = 0;
      ownerInstance.callMethod('onWeappAnimEnd', { nodeId: newVal.nodeId, id: newVal.id, value: current });
      return;
    }
    ownerInstance.requestAnimationFrame(step);
  }
  instance.setStyle(buildStyle(newVal.from, newVal.bindings));
  ownerInstance.requestAnimationFrame(step);
}

module.exports = { onAnim: onAnim };
`;
}

export function templatesSource(
  shapes: any = [],
  keyedChildren = false,
  allowedHosts?: Set<string>,
  wxsPath = '/templates/anim.wxs',
  customComponents: Array<{ tag: string; props?: string[]; events?: string[] }> = [],
) {
  const hostEntries = allowedHosts
    ? Object.entries(hosts).filter(([tag]) => allowedHosts.has(tag))
    : Object.entries(hosts);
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
    const builtinElements = hostEntries.flatMap(([tag, { attributes = [], events = [], optionalEvents = [] }]: any) => {
      const nativeId = attributes.includes('id');
      const props = attributes
        .filter((name: any) => name !== 'id')
        .map((name: any) => ` ${name}="{{node.attributes['${name}']}}"`)
        .join('');
      const baseHandlers = [
        ...events.map((event: any) => ` bind${event}="onWeappEvent"`),
        ...(wxsAnimTags.has(tag) ? [` anim="{{node.anim}}" change:anim="{{rnwAnim.onAnim}}"`] : []),
      ].join('');
      const dataset = `${nativeId ? ' data-testid="{{node.testID}}"' : ''}${events.length ? ' data-node-id="{{node.id}}"' : ''}`;
      let content = ['view', 'text', 'button', 'scroll-view', 'root-portal'].includes(tag) ? children : '';
      if (tag === 'view' || tag === 'scroll-view' || tag === 'root-portal') {
        content =
          depth + 1 < templateDepth
            ? `<rn-segment wx:if="{{node.segment}}" segment="{{node.id}}" /><block wx:else>${keyed}</block>`
            : keyed;
      }
      if (tag === 'picker') content = '<view>{{node.attributes.value}}</view>';
      if (depth + 1 === templateDepth && ['view', 'button', 'scroll-view', 'root-portal'].includes(tag)) {
        content = '<rn-segment wx:if="{{node.segment}}" segment="{{node.id}}" />';
      } else if (depth + 1 === templateDepth && tag === 'text') {
        content = '{{node.children[0].text}}';
      }
      const id = nativeId ? "{{node.attributes['id'] || node.testID}}" : '{{node.testID}}';
      if (optionalEvents.includes('touchmove')) {
        return [
          `    <${tag} wx:elif="{{node.type === '${tag}' && node.watchMove}}" id="${id}" class="{{node.cls}}" style="{{node.style}}"${props}${dataset}${baseHandlers} bindtouchmove="onWeappEvent">${content}</${tag}>`,
          `    <${tag} wx:elif="{{node.type === '${tag}'}}" id="${id}" class="{{node.cls}}" style="{{node.style}}"${props}${dataset}${baseHandlers}>${content}</${tag}>`,
        ];
      }
      return [
        `    <${tag} wx:elif="{{node.type === '${tag}'}}" id="${id}" class="{{node.cls}}" style="{{node.style}}"${props}${dataset}${baseHandlers}>${content}</${tag}>`,
      ];
    });
    const customElements = customComponents.map(({ tag, props: customProps = [], events: customEvents = [] }) => {
      const propBindings = customProps.map((name) => ` ${name}="{{node.attributes['${name}']}}"`).join('');
      const eventBindings = customEvents.map((event) => ` bind${event}="onWeappEvent"`).join('');
      const dataset = customEvents.length ? ' data-node-id="{{node.id}}"' : '';
      return `    <${tag} wx:elif="{{node.type === '${tag}'}}" id="{{node.testID}}" class="{{node.cls}}" style="{{node.style}}"${propBindings}${dataset}${eventBindings}></${tag}>`;
    });
    const elements = [...builtinElements, ...customElements].join('\n');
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
  return `<wxs module="rnwAnim" src="${wxsPath}" />\n${templates.join('\n')}\n${shapes.map(shapeTemplate).join('\n')}${shapes.length ? '\n' : ''}`;
}

export function entrySource(templatePath = '/templates/node.wxml') {
  return `<import src="${templatePath}" />\n<view class="rnw-root">${renderChildren('tree', 0)}</view>\n`;
}

// Segment components must not wrap their tree in `.rnw-root`: the wrapper is a
// viewport-height flex/overflow-hidden box, but virtualHost segment hosts have no
// box of their own, so percentage heights inside would collapse or clip content.
export function segmentEntrySource(templatePath = '/templates/node.wxml') {
  return `<import src="${templatePath}" />\n${renderChildren('tree', 0)}\n`;
}

export function pageTemplate() {
  return `${templatesSource()}${renderChildren('tree', 0)}\n`;
}
