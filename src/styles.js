const unitless = new Set(['flex', 'flexGrow', 'flexShrink', 'opacity', 'zIndex', 'fontWeight', 'order', 'aspectRatio', 'WebkitLineClamp']);
const edges = ['Top', 'Right', 'Bottom', 'Left'];

function flatten(style) {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return style || undefined;
}

export const StyleSheet = {
  create: (styles) => styles,
  flatten,
  compose: (first, second) => first && second ? [first, second] : first || second,
  absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  hairlineWidth: 1,
};

export function toMiniStyle(style, defaults = {}) {
  const values = flatten(style);
  const input = { ...defaults, ...values };
  if (typeof values?.flex === 'number' && values.flex > 0 && values.flexShrink === undefined) {
    delete input.flexShrink;
  }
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
  if (input.borderStyle != null || borderWidth != null || edges.some((edge) => input[`border${edge}Width`] != null)) {
    input.borderStyle ??= 'solid';
    delete input.borderWidth;
    for (const edge of edges) input[`border${edge}Width`] ??= borderWidth ?? 0;
  }
  return Object.entries(input).filter(([, value]) => value != null).map(([name, value]) => {
    const property = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    const cssValue = name === 'transform' && Array.isArray(value) ? value.flatMap((entry) =>
      Object.entries(entry).map(([transform, amount]) => {
        const argument = typeof amount === 'number' && /^(translate|perspective)/.test(transform) ? `${amount}px` : amount;
        return `${transform}(${argument})`;
      })).join(' ') : typeof value === 'number' && !unitless.has(name) ? `${value}px` : value;
    return `${property}:${cssValue}`;
  }).join(';');
}
