const unitless = new Set([
  'flex',
  'flexGrow',
  'flexShrink',
  'opacity',
  'zIndex',
  'fontWeight',
  'order',
  'aspectRatio',
  'WebkitLineClamp',
]);
const edges = ['Top', 'Right', 'Bottom', 'Left'];
const unit = typeof __RN_WEAPP_UNIT__ === 'undefined' ? 'px' : __RN_WEAPP_UNIT__;
const ratio = typeof __RN_WEAPP_RPX_RATIO__ === 'undefined' ? 2 : __RN_WEAPP_RPX_RATIO__;
const STYLE_CACHE_LIMIT = 512;
const styleCache = new Map<string, { entries: [string, unknown][]; css: string }>();
const sheetObjects = new WeakSet<object>();
const sheetPlainCache = new WeakMap<object, string>();
const sheetDefaultsCache = new WeakMap<object, WeakMap<object, string>>();
const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';

function freezeDev(value: any, seen = new WeakSet<object>()) {
  if (!isDev || !value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) freezeDev(item, seen);
  } else {
    for (const item of Object.values(value)) freezeDev(item, seen);
  }
  Object.freeze(value);
}

function length(value: any) {
  return unit === 'px' ? `${value}px` : `${+(value * ratio).toFixed(3)}rpx`;
}

function flatten(style: any): any {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return style || undefined;
}

const absoluteFill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 };

export const StyleSheet = {
  create: (styles: any) => {
    if (styles && typeof styles === 'object' && !Array.isArray(styles)) {
      for (const entry of Object.values(styles)) {
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
          sheetObjects.add(entry);
          freezeDev(entry);
        }
      }
      if (isDev) Object.freeze(styles);
    }
    return styles;
  },
  flatten,
  compose: (first: any, second: any) => (first && second ? [first, second] : first || second),
  absoluteFill,
  absoluteFillObject: absoluteFill,
  hairlineWidth: 1,
  setStyleAttributePreprocessor() {},
};

function alias(input: any, from: any, to: any) {
  if (input[from] != null && input[to] == null) input[to] = input[from];
  delete input[from];
}

function alphaValue(value: any) {
  return +value.toFixed(3);
}

function colorWithOpacity(color: any = '#000', opacity: any = 1) {
  const value = String(color).trim();
  const named = { black: [0, 0, 0, 1], white: [255, 255, 255, 1], transparent: [0, 0, 0, 0] }[value];
  let rgba = named;
  const hex = /^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.exec(value);
  if (hex) {
    const raw = hex[1].length === 3 ? [...hex[1]].map((char: any) => char + char).join('') : hex[1];
    rgba = [0, 2, 4].map((index: any) => parseInt(raw.slice(index, index + 2), 16));
    rgba[3] = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1;
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1].split(',').map((part: any) => Number(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite))
      rgba = [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  if (!rgba) return value;
  return `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${alphaValue(rgba[3] * opacity)})`;
}

function shadowBox(value: any) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return undefined;
  return value
    .map((shadow: any) =>
      [
        shadow.inset ? 'inset' : '',
        length(shadow.offsetX ?? 0),
        length(shadow.offsetY ?? 0),
        length(shadow.blurRadius ?? 0),
        length(shadow.spreadDistance ?? 0),
        shadow.color ?? '#000',
      ]
        .filter((part: any) => part !== '')
        .join(' '),
    )
    .join(',');
}

function gradientStops(stops: any = []) {
  return stops
    .map((stop: any) =>
      [
        stop.color,
        ...(stop.positions ?? []).map((position: any) => (typeof position === 'number' ? length(position) : position)),
      ].join(' '),
    )
    .join(', ');
}

function gradients(value: any) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return undefined;
  const items = value.flatMap((item: any) => {
    const stops = gradientStops(item?.colorStops);
    if (item?.type === 'linear-gradient')
      return [`linear-gradient(${item.direction ? `${item.direction}, ` : ''}${stops})`];
    if (item?.type === 'radial-gradient') return [`radial-gradient(${stops})`];
    return [];
  });
  return items.length ? items.join(',') : undefined;
}

function filterEffect(value: any) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return undefined;
  const unitlessFilters = new Set(['brightness', 'contrast', 'grayscale', 'invert', 'opacity', 'saturate', 'sepia']);
  const names: Record<string, string> = { hueRotate: 'hue-rotate', dropShadow: 'drop-shadow' };
  return value
    .flatMap((entry: any) =>
      Object.entries(entry ?? {}).map(([name, amount]: any) => {
        const cssName = names[name] ?? name.replace(/[A-Z]/g, (letter: any) => `-${letter.toLowerCase()}`);
        if (name === 'dropShadow') {
          if (typeof amount === 'string') return `drop-shadow(${amount})`;
          return `drop-shadow(${length(amount.offsetX ?? 0)} ${length(amount.offsetY ?? 0)} ${length(amount.standardDeviation ?? 0)} ${amount.color ?? '#000'})`;
        }
        const argument = typeof amount === 'number' && !unitlessFilters.has(name) ? length(amount) : amount;
        return `${cssName}(${argument})`;
      }),
    )
    .join(' ');
}

function transformValue(value: any) {
  if (!Array.isArray(value)) return value;
  return value
    .flatMap((entry: any) =>
      Object.entries(entry).map(([transform, amount]: any) => {
        const argument =
          typeof amount === 'number' && /^(translate|perspective)/.test(transform) ? length(amount) : amount;
        return `${transform}(${argument})`;
      }),
    )
    .join(' ');
}

export function toMiniStyle(style: any, defaults?: any) {
  if (style == null && defaults == null) return '';
  const isSheet = style != null && typeof style === 'object' && !Array.isArray(style) && sheetObjects.has(style);
  if (isSheet) {
    if (defaults === undefined) {
      const hit = sheetPlainCache.get(style);
      if (hit !== undefined) return hit;
    } else if (defaults && typeof defaults === 'object') {
      const hit = sheetDefaultsCache.get(style)?.get(defaults);
      if (hit !== undefined) return hit;
    }
  }
  const values = flatten(style);
  const input = defaults ? { ...defaults, ...values } : { ...values };
  if (typeof values?.flex === 'number' && values.flex > 0 && values.flexShrink === undefined) {
    delete input.flexShrink;
  } else if (defaults === undefined && values?.flex === 0 && values.flexShrink === undefined) {
    input.flexShrink = 0;
  }

  // Nested values remain mutable, so only scalar snapshots can reuse CSS.
  const entries = isSheet ? [] : Object.entries(input);
  const cacheKey =
    !isSheet &&
    entries.every(
      ([, value]) =>
        value == null ||
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value)),
    )
      ? JSON.stringify(entries)
      : undefined;
  if (cacheKey !== undefined) {
    const cached = styleCache.get(cacheKey);
    if (
      cached &&
      entries.every(
        ([name, value], index) => name === cached.entries[index][0] && Object.is(value, cached.entries[index][1]),
      )
    ) {
      styleCache.delete(cacheKey);
      styleCache.set(cacheKey, cached);
      return cached.css;
    }
  }

  for (const property of ['margin', 'padding']) {
    alias(input, `${property}Block`, `${property}Vertical`);
    alias(input, `${property}Inline`, `${property}Horizontal`);
    alias(input, `${property}BlockStart`, `${property}Top`);
    alias(input, `${property}BlockEnd`, `${property}Bottom`);
    alias(input, `${property}InlineStart`, `${property}Left`);
    alias(input, `${property}InlineEnd`, `${property}Right`);
  }
  alias(input, 'paddingStart', 'paddingLeft');
  alias(input, 'paddingEnd', 'paddingRight');
  alias(input, 'marginStart', 'marginLeft');
  alias(input, 'marginEnd', 'marginRight');
  alias(input, 'start', 'left');
  alias(input, 'end', 'right');
  alias(input, 'borderStartWidth', 'borderLeftWidth');
  alias(input, 'borderEndWidth', 'borderRightWidth');
  alias(input, 'borderStartColor', 'borderLeftColor');
  alias(input, 'borderEndColor', 'borderRightColor');
  alias(input, 'borderTopStartRadius', 'borderTopLeftRadius');
  alias(input, 'borderTopEndRadius', 'borderTopRightRadius');
  alias(input, 'borderBottomStartRadius', 'borderBottomLeftRadius');
  alias(input, 'borderBottomEndRadius', 'borderBottomRightRadius');

  for (const property of ['margin', 'padding']) {
    const generic = input[property];
    const horizontal = input[`${property}Horizontal`] ?? generic;
    const vertical = input[`${property}Vertical`] ?? generic;
    delete input[property];
    delete input[`${property}Horizontal`];
    delete input[`${property}Vertical`];
    for (const edge of edges) {
      input[`${property}${edge}`] ??= edge === 'Left' || edge === 'Right' ? horizontal : vertical;
    }
  }
  // Expand widths so WXSS cannot restore a default width on an unspecified edge.
  const borderWidth = input.borderWidth;
  if (
    input.borderStyle != null ||
    borderWidth != null ||
    edges.some((edge: any) => input[`border${edge}Width`] != null)
  ) {
    input.borderStyle ??= 'solid';
    delete input.borderWidth;
    for (const edge of edges) input[`border${edge}Width`] ??= borderWidth ?? 0;
  }

  if (input.boxShadow != null) input.boxShadow = shadowBox(input.boxShadow);
  if (input.boxShadow == null && Number(input.shadowOpacity) > 0) {
    const offset = input.shadowOffset ?? {};
    input.boxShadow = `${length(offset.width ?? 0)} ${length(offset.height ?? 0)} ${length(input.shadowRadius ?? 0)} ${colorWithOpacity(input.shadowColor ?? '#000', input.shadowOpacity)}`;
  }
  if (input.boxShadow == null && Number(input.elevation) > 0) {
    input.boxShadow = `0 ${length(input.elevation / 2)} ${length(input.elevation)} rgba(0,0,0,0.25)`;
  }
  for (const key of ['shadowColor', 'shadowOffset', 'shadowOpacity', 'shadowRadius', 'elevation']) delete input[key];

  if (input.textShadowColor != null || input.textShadowOffset != null || input.textShadowRadius != null) {
    const offset = input.textShadowOffset ?? {};
    input.textShadow = `${length(offset.width ?? 0)} ${length(offset.height ?? 0)} ${length(input.textShadowRadius ?? 0)} ${input.textShadowColor ?? '#000'}`;
  }
  for (const key of ['textShadowColor', 'textShadowOffset', 'textShadowRadius']) delete input[key];

  if (Array.isArray(input.fontVariant)) {
    const numeric = input.fontVariant.filter((item: any) => /^(tabular|proportional|lining|oldstyle)-nums$/.test(item));
    if (numeric.length) input.fontVariantNumeric = numeric.join(' ');
    if (input.fontVariant.includes('small-caps')) input.fontVariantCaps = 'small-caps';
    delete input.fontVariant;
  }

  if (input.pointerEvents !== 'none' && input.pointerEvents !== 'auto') delete input.pointerEvents;
  if (input.writingDirection != null && input.direction == null) input.direction = input.writingDirection;
  delete input.writingDirection;
  for (const key of [
    'textAlignVertical',
    'includeFontPadding',
    'tintColor',
    'resizeMode',
    'overlayColor',
    'borderCurve',
  ])
    delete input[key];

  if (input.transform != null) input.transform = transformValue(input.transform);
  if (Array.isArray(input.transformOrigin)) {
    input.transformOrigin = input.transformOrigin
      .filter((part: any) => part != null)
      .map((part: any) => (typeof part === 'number' ? length(part) : part))
      .join(' ');
  }
  const backgroundImage = input.experimental_backgroundImage ?? input.backgroundImage;
  if (backgroundImage != null) input.backgroundImage = gradients(backgroundImage);
  delete input.experimental_backgroundImage;
  if (input.filter != null) input.filter = filterEffect(input.filter);

  const css = Object.entries(input)
    .filter(
      ([, value]: any) =>
        value != null && !(typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.semantic)),
    )
    .map(([name, value]: any) => {
      const property = name.replace(/[A-Z]/g, (letter: any) => `-${letter.toLowerCase()}`);
      const cssValue = typeof value === 'number' && !unitless.has(name) ? length(value) : value;
      return `${property}:${cssValue}`;
    })
    .join(';');
  if (isSheet) {
    if (defaults === undefined) {
      sheetPlainCache.set(style, css);
    } else if (defaults && typeof defaults === 'object') {
      let nestedMap = sheetDefaultsCache.get(style);
      if (!nestedMap) {
        nestedMap = new WeakMap();
        sheetDefaultsCache.set(style, nestedMap);
      }
      nestedMap.set(defaults, css);
    }
  }
  if (cacheKey !== undefined) {
    if (styleCache.size >= STYLE_CACHE_LIMIT) styleCache.delete(styleCache.keys().next().value!);
    styleCache.set(cacheKey, { entries, css });
  }
  return css;
}
