import { useRouter as useTaroRouter } from '@tarojs/taro';

declare const wx: {
  navigateTo(options: { url: string }): void;
  navigateBack(): void;
};

export type ProductHref = { pathname: '/product/[id]'; params: { id: string } };

export function useRouter() {
  return {
    push({ params }: ProductHref) {
      const id = encodeURIComponent(params.id);
      wx.navigateTo({ url: `/pages/detail/index?id=${id}` });
    },
    back() { wx.navigateBack(); },
  };
}

export function useLocalSearchParams<T>() {
  const { params } = useTaroRouter();
  let id = params.id;
  if (typeof id === 'string') {
    try { id = decodeURIComponent(id); }
    catch { /* Preserve a value the host already decoded. */ }
  }
  return { id } as T;
}
