import { createElement } from 'react';
import { View } from '@react-native-weapp/components/components/primitives';

function point(value: any, fallback: any) {
  if (Array.isArray(value)) return { x: value[0], y: value[1] };
  if (value && typeof value === 'object') return { x: value.x ?? 0, y: value.y ?? 0 };
  return fallback;
}

export function LinearGradient({ colors = [], start, end, locations, style, children, ...rest }: any) {
  const from = point(start, { x: 0.5, y: 0 });
  const to = point(end, { x: 0.5, y: 1 });
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const angle = ((Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) % 360) + 360) % 360;
  const stops = colors.map((color: any, index: any) => {
    const location = locations?.[index] ?? (colors.length > 1 ? index / (colors.length - 1) : 0);
    return `${color} ${Math.round(location * 100)}%`;
  });
  const gradient = `linear-gradient(${angle}deg, ${stops.join(', ')})`;
  return createElement(View, { ...rest, style: [{ backgroundImage: gradient }, style] }, children);
}
export default { LinearGradient };
