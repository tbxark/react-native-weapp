import { createElement } from 'react';
import { View } from '@react-native-weapp/components/components/primitives';

export function GlassView({ children, glassEffectStyle, tintColor, isInteractive, ...rest }: any) {
  return createElement(View, rest, children);
}
export function GlassContainer({ children, spacing, ...rest }: any) {
  return createElement(View, rest, children);
}
export function isLiquidGlassAvailable() {
  return false;
}
export function isGlassEffectAPIAvailable() {
  return false;
}
export default { GlassView, GlassContainer, isLiquidGlassAvailable, isGlassEffectAPIAvailable };
