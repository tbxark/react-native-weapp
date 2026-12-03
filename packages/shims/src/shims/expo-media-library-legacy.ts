import { mediaApi, mediaUnavailable } from './media-permissions.js';
export {
  PermissionStatus,
  getPermissionsAsync,
  requestPermissionsAsync,
  usePermissions,
} from './expo-media-library-permissions.js';

export const MediaType = { audio: 'audio', photo: 'photo', video: 'video', unknown: 'unknown' } as const;
export const SortBy = {
  default: 'default',
  mediaType: 'mediaType',
  width: 'width',
  height: 'height',
  creationTime: 'creationTime',
  modificationTime: 'modificationTime',
  duration: 'duration',
} as const;
const pkg = 'expo-media-library';
const unavailable = (method: string) =>
  mediaUnavailable(pkg, method, 'WeChat cannot enumerate, identify, modify or subscribe to the system photo library');
const unsupported =
  (method: string) =>
  async (..._args: unknown[]): Promise<never> => {
    throw unavailable(method);
  };

export async function isAvailableAsync() {
  return false;
}
export async function saveToLibraryAsync(localUri: string): Promise<void> {
  if (
    typeof localUri !== 'string' ||
    !/^(?:wxfile:\/\/(?:tmp|usr)\/|https?:\/\/(?:tmp|usr)\/|\/(?:tmp|usr)\/).+/i.test(localUri) ||
    /[\u0000-\u001f\u007f?#]/.test(localUri) ||
    localUri.split('/').includes('..')
  ) {
    throw mediaUnavailable(
      pkg,
      'saveToLibraryAsync',
      'a resolved WeChat local or temporary file path is required; remote and foreign file URIs are unsupported',
    );
  }
  const extension = /\.([a-z0-9]+)$/i.exec(localUri)?.[1].toLowerCase();
  const method =
    extension === 'mp4'
      ? 'saveVideoToPhotosAlbum'
      : ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(extension ?? '')
        ? 'saveImageToPhotosAlbum'
        : undefined;
  if (!method)
    throw mediaUnavailable(
      pkg,
      'saveToLibraryAsync',
      'an image file extension or mp4 video is required; other media types are unsupported',
    );
  const api = mediaApi(pkg, method);
  await new Promise<void>((resolve, reject) =>
    api[method]({ filePath: localUri, success: () => resolve(), fail: reject }),
  );
}

export const presentPermissionsPickerAsync = unsupported('presentPermissionsPickerAsync');
export const createAssetAsync = unsupported('createAssetAsync');
export const addAssetsToAlbumAsync = unsupported('addAssetsToAlbumAsync');
export const removeAssetsFromAlbumAsync = unsupported('removeAssetsFromAlbumAsync');
export const deleteAssetsAsync = unsupported('deleteAssetsAsync');
export const getAssetInfoAsync = unsupported('getAssetInfoAsync');
export const getAssetContentUriAsync = unsupported('getAssetContentUriAsync');
export const getAlbumsAsync = unsupported('getAlbumsAsync');
export const getAlbumAsync = unsupported('getAlbumAsync');
export const createAlbumAsync = unsupported('createAlbumAsync');
export const deleteAlbumsAsync = unsupported('deleteAlbumsAsync');
export const getAssetsAsync = unsupported('getAssetsAsync');
export const getMomentsAsync = unsupported('getMomentsAsync');
export const migrateAlbumIfNeededAsync = unsupported('migrateAlbumIfNeededAsync');
export const albumNeedsMigrationAsync = unsupported('albumNeedsMigrationAsync');
export const setAssetFavoriteAsync = unsupported('setAssetFavoriteAsync');
export function addListener(..._args: unknown[]): never {
  throw unavailable('addListener');
}
export function removeAllListeners(): never {
  throw unavailable('removeAllListeners');
}
export function removeSubscription(subscription: { remove(): void }): void {
  subscription.remove();
}
