import { createElement } from 'react';
import { View, Image as RNImage } from '@react-native-weapp/components/components/primitives';
import { utf8ToBase64 } from './base64.js';

const attributeNames: Record<string, string> = {
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  strokeDasharray: 'stroke-dasharray',
  strokeDashoffset: 'stroke-dashoffset',
  strokeOpacity: 'stroke-opacity',
  fillOpacity: 'fill-opacity',
  fillRule: 'fill-rule',
  clipRule: 'clip-rule',
  clipPath: 'clip-path',
  stopColor: 'stop-color',
  stopOpacity: 'stop-opacity',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  fontFamily: 'font-family',
  textAnchor: 'text-anchor',
  strokeMiterlimit: 'stroke-miterlimit',
};
const geometryAttributes = new Set([
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'width',
  'height',
  'points',
  'viewBox',
  'preserveAspectRatio',
  'offset',
  'gradientUnits',
  'gradientTransform',
  'id',
  'href',
  'xlinkHref',
  'opacity',
  'fill',
  'stroke',
  'color',
  'transform',
  'rotate',
  'scale',
  'origin',
  'originX',
  'originY',
]);
const skipProps = new Set(['children', 'style', 'onLayout', 'testID', 'ref', 'key']);

function escapeXml(value: any) {
  return String(value).replace(
    /[&<>"]/g,
    (char: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[char],
  );
}
function attributeName(prop: any) {
  return attributeNames[prop] ?? prop.replace(/[A-Z]/g, (letter: any) => `-${letter.toLowerCase()}`);
}
function serializeAttributes(props: any, color: any) {
  const parts: any[] = [];
  for (const [prop, value] of Object.entries(props)) {
    if (skipProps.has(prop) || value == null || typeof value === 'function' || typeof value === 'object') continue;
    if (!geometryAttributes.has(prop) && !attributeNames[prop]) continue;
    const resolved = value === 'currentColor' ? color : value;
    parts.push(`${attributeName(prop)}="${escapeXml(resolved)}"`);
  }
  return parts.length ? ` ${parts.join(' ')}` : '';
}

function unwrapType(type: any) {
  let current = type;
  for (let depth = 0; depth < 10; depth++) {
    if (current?.__svgTag || typeof current === 'string' || typeof current === 'function') return current;
    if (current?.render) current = current.render;
    else if (current?.type) current = current.type;
    else return current;
  }
  return current;
}

function serializeNode(node: any, color: any, out: any) {
  if (node == null || node === false || node === true) return;
  if (Array.isArray(node)) {
    for (const child of node) serializeNode(child, color, out);
    return;
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(escapeXml(node));
    return;
  }
  if (typeof node !== 'object') return;
  let type = node.type;
  const props = node.props ?? {};
  if (typeof type === 'symbol' || (type?.$$typeof && !type.render && !type.type && typeof type !== 'function')) {
    serializeNode(props.children, color, out);
    return;
  }
  type = unwrapType(type);
  let tag = type?.__svgTag;
  let elementProps = props;
  if (!tag && typeof type === 'function') {
    let rendered: any = null;
    try {
      rendered = type(props);
    } catch {
      rendered = null;
    }
    if (rendered && rendered !== node) {
      serializeNode(rendered, color, out);
      return;
    }
  }
  if (!tag) {
    serializeNode(props.children, color, out);
    return;
  }
  const attributes = serializeAttributes(elementProps, color);
  const children: any[] = [];
  serializeNode(elementProps.children, color, children);
  out.push(children.length ? `<${tag}${attributes}>${children.join('')}</${tag}>` : `<${tag}${attributes}/>`);
}

const cache = new Map();
function dataUri(xml: any) {
  if (cache.has(xml)) return cache.get(xml);
  const uri = `data:image/svg+xml;base64,${utf8ToBase64(xml)}`;
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(xml, uri);
  return uri;
}

function renderSvgView({ xml, width, height, style, testID, ...rest }: any) {
  const sizeStyle = {
    ...(width != null ? { width } : {}),
    ...(height != null ? { height } : {}),
  };
  if (width == null && height == null) sizeStyle.width = '100%';
  return createElement(View, {
    ...rest,
    testID,
    style: [
      sizeStyle,
      style,
      {
        backgroundImage: `url("${dataUri(xml)}")`,
        backgroundSize: '100% 100%',
        backgroundRepeat: 'no-repeat',
      },
    ],
  });
}

export function Svg({ width, height, viewBox, color = '#000', fill, stroke, style, children, testID, ...rest }: any) {
  const content: any[] = [];
  serializeNode(children, color, content);
  let box = viewBox;
  if (!box && typeof width === 'number' && typeof height === 'number') box = `0 0 ${width} ${height}`;
  const xml = `<svg xmlns="http://www.w3.org/2000/svg"${box ? ` viewBox="${escapeXml(box)}"` : ''}${width != null ? ` width="${escapeXml(width)}"` : ''}${height != null ? ` height="${escapeXml(height)}"` : ''}${fill ? ` fill="${escapeXml(fill === 'currentColor' ? color : fill)}"` : ''}${stroke ? ` stroke="${escapeXml(stroke === 'currentColor' ? color : stroke)}"` : ''}>${content.join('')}</svg>`;
  return renderSvgView({ xml, width, height, style, testID });
}

function makeShape(tag: any) {
  const component = function SvgShape() {
    return null;
  };
  component.__svgTag = tag;
  return component;
}
export const G = makeShape('g');
export const Path = makeShape('path');
export const Circle = makeShape('circle');
export const Ellipse = makeShape('ellipse');
export const Rect = makeShape('rect');
export const Line = makeShape('line');
export const Polyline = makeShape('polyline');
export const Polygon = makeShape('polygon');
export const Text = makeShape('text');
export const TSpan = makeShape('tspan');
export const TextPath = makeShape('textPath');
export const Defs = makeShape('defs');
export const LinearGradient = makeShape('linearGradient');
export const RadialGradient = makeShape('radialGradient');
export const Stop = makeShape('stop');
export const ClipPath = makeShape('clipPath');
export const Mask = makeShape('mask');
export const Use = makeShape('use');
export const Symbol = makeShape('symbol');
export const Pattern = makeShape('pattern');
export const ForeignObject = makeShape('foreignObject');
export const Image = makeShape('image');

export function SvgXml({ xml, width, height, color, style, testID }: any) {
  const colored = color ? String(xml).replace(/currentColor/g, color) : xml;
  return renderSvgView({ xml: colored, width, height, style, testID });
}
export function SvgUri({ uri, width, height, style, ...rest }: any) {
  return createElement(RNImage, { source: { uri }, resizeMode: 'contain', style: [{ width, height }, style], ...rest });
}
export default Svg;
