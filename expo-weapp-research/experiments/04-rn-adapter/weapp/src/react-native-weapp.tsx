import { Image as MiniImage, Input, ScrollView as MiniScrollView, Text as MiniText, View as MiniView } from '@tarojs/components';
import { forwardRef, type ComponentProps, type ElementRef, type ReactNode } from 'react';
import { toMiniStyle, type Style, type StyleProp } from './styles';

export { Platform } from './platform';
export { StyleSheet } from './styles';

type BoxProps = { children?: ReactNode; style?: StyleProp; testID?: string };
const viewDefaults: Style = { display: 'flex', flexDirection: 'column', flexShrink: 0, position: 'relative' };

export const View = forwardRef<ElementRef<typeof MiniView>, BoxProps>(function View({ children, style, testID }, ref) {
  return <MiniView ref={ref} id={testID} style={toMiniStyle(style, viewDefaults)}>{children}</MiniView>;
});

export const Text = forwardRef<ElementRef<typeof MiniText>, BoxProps>(function Text({ children, style, testID }, ref) {
  return <MiniText ref={ref} id={testID} style={toMiniStyle(style)}>{children}</MiniText>;
});

type PressableProps = BoxProps & {
  disabled?: boolean;
  onPress?: ComponentProps<typeof MiniView>['onClick'];
};

export const Pressable = forwardRef<ElementRef<typeof MiniView>, PressableProps>(
  function Pressable({ children, disabled, onPress, style, testID }, ref) {
    return (
      <MiniView ref={ref} id={testID} style={toMiniStyle(style, viewDefaults)} onClick={disabled ? undefined : onPress}>
        {children}
      </MiniView>
    );
  },
);

export function TextInput({ value, placeholder, onChangeText, style }: Omit<BoxProps, 'children'> & {
  value: string;
  placeholder?: string;
  onChangeText?: (value: string) => void;
}) {
  return (
    <Input value={value} placeholder={placeholder} style={toMiniStyle(style)}
      onInput={(event) => { onChangeText?.(event.detail.value); }} />
  );
}

export function Image({ source, style }: { source: { uri: string }; style?: StyleProp }) {
  return <MiniImage src={source.uri} mode="aspectFill" style={toMiniStyle(style)} />;
}

export function ScrollView({ children, style }: BoxProps) {
  return <MiniScrollView scrollY style={toMiniStyle(style)}>{children}</MiniScrollView>;
}
