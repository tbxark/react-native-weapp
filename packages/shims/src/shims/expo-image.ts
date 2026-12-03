import { createElement } from 'react';
import { Image as RNImage } from '@react-native-weapp/components/components/primitives';

const fitModes: Record<string, string> = {
  cover: 'cover',
  contain: 'contain',
  fill: 'stretch',
  none: 'center',
  'scale-down': 'contain',
};

function normalizeSource(source: any) {
  const first = Array.isArray(source) ? source[0] : source;
  return first;
}

export function Image({
  source,
  contentFit = 'cover',
  style,
  onLoad,
  onError,
  onLoadStart,
  onLoadEnd,
  placeholder,
  transition,
  cachePolicy,
  priority,
  recyclingKey,
  blurRadius,
  tintColor,
  contentPosition,
  allowDownscaling,
  alt,
  accessibilityLabel,
  ...rest
}: any) {
  return createElement(RNImage, {
    ...rest,
    source: normalizeSource(source),
    resizeMode: fitModes[contentFit] ?? 'cover',
    style,
    onLoadStart,
    onError,
    onLoadEnd,
    onLoad:
      onLoad &&
      ((event: any) =>
        onLoad({
          ...event,
          source: {
            url: event?.nativeEvent?.source?.uri ?? '',
            width: event?.nativeEvent?.source?.width,
            height: event?.nativeEvent?.source?.height,
            mediaType: null,
          },
          cacheType: 'none',
        })),
  });
}
Image.prefetch = () => Promise.resolve(true);
Image.clearMemoryCache = () => Promise.resolve(false);
Image.clearDiskCache = () => Promise.resolve(true);
Image.getCachePathAsync = () => Promise.resolve(null);
export const ImageContentFit = {
  cover: 'cover',
  contain: 'contain',
  fill: 'fill',
  none: 'none',
  scaleDown: 'scale-down',
};
export const ImageContentPosition = { center: 'center', top: 'top', bottom: 'bottom', left: 'left', right: 'right' };
export default { Image };
