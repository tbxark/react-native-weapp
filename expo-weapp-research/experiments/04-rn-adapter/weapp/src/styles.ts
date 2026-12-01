export type Style = Record<string, string | number | null | undefined>;
export type StyleProp = Style | false | null | undefined | readonly StyleProp[];

const unitless = new Set(['flex', 'flexGrow', 'flexShrink', 'opacity', 'zIndex', 'fontWeight', 'order', 'aspectRatio']);
const borderWidths = ['borderWidth', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'];
const axes = {
  marginHorizontal: ['marginLeft', 'marginRight'],
  marginVertical: ['marginTop', 'marginBottom'],
  paddingHorizontal: ['paddingLeft', 'paddingRight'],
  paddingVertical: ['paddingTop', 'paddingBottom'],
} as const;

function flatten(style: StyleProp): Style | undefined {
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map(flatten));
  }
  return style ? style as Style : undefined;
}

export const StyleSheet = {
  create<T extends Record<string, Style>>(styles: T): T {
    return styles;
  },
  flatten,
};

export function toMiniStyle(style: StyleProp, defaults: Style = {}): Record<string, string | number> {
  const values = flatten(style);
  const input = { ...defaults };
  if (values && (values.borderStyle != null || borderWidths.some((side) => values[side] != null))) {
    // CSS gives a solid border a default width, whereas RN starts with zero width.
    Object.assign(input, { borderStyle: 'solid', borderWidth: 0 });
  }
  Object.assign(input, values);
  if (typeof values?.flex === 'number' && values.flex > 0 && values.flexShrink === undefined) {
    delete input.flexShrink;
  }
  const output: Record<string, string | number> = {};

  for (const [name, value] of Object.entries(input)) {
    if (value == null) continue;
    const cssValue = typeof value === 'number' && !unitless.has(name) ? `${value}px` : value;
    if (Object.prototype.hasOwnProperty.call(axes, name)) {
      for (const side of axes[name as keyof typeof axes]) {
        if (input[side] == null) output[side] = cssValue;
      }
    } else {
      output[name] = cssValue;
    }
  }
  return output;
}
