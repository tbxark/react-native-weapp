import { View } from '@tarojs/components';
import type { ReactNode } from 'react';

export { Text, View } from '@tarojs/components';

export function Pressable({ onPress, children }: { onPress(): void; children: ReactNode }) {
  return <View onClick={onPress}>{children}</View>;
}
