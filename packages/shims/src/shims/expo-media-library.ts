import { mediaUnavailable } from './media-permissions.js';
export {
  PermissionStatus,
  getPermissionsAsync,
  requestPermissionsAsync,
  usePermissions,
} from './expo-media-library-permissions.js';
export {
  presentPermissionsPickerAsync,
  createAssetAsync,
  addAssetsToAlbumAsync,
  removeAssetsFromAlbumAsync,
  deleteAssetsAsync,
  getAssetInfoAsync,
  getAssetContentUriAsync,
  getAlbumsAsync,
  getAlbumAsync,
  createAlbumAsync,
  deleteAlbumsAsync,
  getAssetsAsync,
  getMomentsAsync,
  migrateAlbumIfNeededAsync,
  albumNeedsMigrationAsync,
  setAssetFavoriteAsync,
  addListener,
  removeAllListeners,
} from './expo-media-library-legacy.js';

export const AlbumType = { ALBUM: 'album', SMART_ALBUM: 'smartAlbum' } as const;
export const MediaType = { UNKNOWN: 'unknown', IMAGE: 'image', AUDIO: 'audio', VIDEO: 'video' } as const;
export const MediaSubtype = {
  DEPTH_EFFECT: 'depthEffect',
  HDR: 'hdr',
  HIGH_FRAME_RATE: 'highFrameRate',
  LIVE_PHOTO: 'livePhoto',
  PANORAMA: 'panorama',
  SCREENSHOT: 'screenshot',
  STREAM: 'stream',
  TIME_LAPSE: 'timelapse',
  SPATIAL_MEDIA: 'spatialMedia',
  VIDEO_CINEMATIC: 'videoCinematic',
  ANIMATION: 'animation',
  SCREEN_RECORDING: 'screenRecording',
} as const;
export const AssetUriVersion = { CURRENT: 'current', ORIGINAL: 'original' } as const;
export const AssetField = {
  CREATION_TIME: 'creationTime',
  MODIFICATION_TIME: 'modificationTime',
  MEDIA_TYPE: 'mediaType',
  WIDTH: 'width',
  HEIGHT: 'height',
  DURATION: 'duration',
  IS_FAVORITE: 'isFavorite',
  MEDIA_SUBTYPES: 'mediaSubtypes',
} as const;
const unavailable = (method: string) =>
  mediaUnavailable(
    'expo-media-library',
    method,
    'the system photo library has no equivalent WeChat Asset, Album or Query identity; use expo-media-library/legacy only for write-only saving',
  );
const unsupported =
  (method: string) =>
  async (..._args: unknown[]): Promise<never> => {
    throw unavailable(method);
  };

export class Asset {
  constructor(..._args: unknown[]) {
    throw unavailable('Asset');
  }
  static create = unsupported('Asset.create');
  static delete = unsupported('Asset.delete');
}
export class Album {
  constructor(..._args: unknown[]) {
    throw unavailable('Album');
  }
  static create = unsupported('Album.create');
  static delete = unsupported('Album.delete');
  static get = unsupported('Album.get');
  static getAll = unsupported('Album.getAll');
  static getAlbumsMetadata = unsupported('Album.getAlbumsMetadata');
  static getSmartAlbums = unsupported('Album.getSmartAlbums');
}
export class Query {
  constructor(..._args: unknown[]) {
    throw unavailable('Query');
  }
}
export const presentPermissionsPicker = unsupported('presentPermissionsPicker');
export const isAvailableAsync = unsupported('isAvailableAsync');
export const saveToLibraryAsync = unsupported('saveToLibraryAsync');
export function removeSubscription(..._args: unknown[]): never {
  throw unavailable('removeSubscription');
}
