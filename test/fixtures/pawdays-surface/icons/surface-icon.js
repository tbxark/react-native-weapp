import { createElement, forwardRef } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

const iconNode = [
  ['path', { d: 'M4 7V4h3', key: 'a' }],
  ['path', { d: 'M17 4h3v3', key: 'b' }],
  ['circle', { cx: 12, cy: 12, r: 5, key: 'c' }],
];
const tags = { path: Path, circle: Circle };

export const SurfaceIcon = forwardRef(function SurfaceIcon(
  { color = 'currentColor', size = 24, strokeWidth = 2, testID },
  ref,
) {
  return createElement(
    Svg,
    { ref, width: size, height: size, viewBox: '0 0 24 24', color, testID },
    iconNode.map(([tag, props]) =>
      createElement(tags[tag], {
        ...props,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
      }),
    ),
  );
});
