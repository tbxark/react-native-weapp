import { useCallback } from 'react';
import { mediaApi, mediaPermission, mediaUnavailable, useMediaPermissions } from './media-permissions.js';

export const MediaTypeOptions = { All: 'All', Images: 'Images', Videos: 'Videos' } as const;
export const CameraType = { back: 'back', front: 'front' } as const;
export const PermissionStatus = { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' } as const;
export const UIImagePickerPresentationStyle = {
  FULL_SCREEN: 'fullScreen',
  PAGE_SHEET: 'pageSheet',
  FORM_SHEET: 'formSheet',
  CURRENT_CONTEXT: 'currentContext',
  OVER_FULL_SCREEN: 'overFullScreen',
  OVER_CURRENT_CONTEXT: 'overCurrentContext',
  POPOVER: 'popover',
  AUTOMATIC: 'automatic',
} as const;
export const UIImagePickerControllerQualityType = {
  High: 0,
  Medium: 1,
  Low: 2,
  VGA640x480: 3,
  IFrame1280x720: 4,
  IFrame960x540: 5,
} as const;
export const UIImagePickerPreferredAssetRepresentationMode = {
  Automatic: 'automatic',
  Compatible: 'compatible',
  Current: 'current',
} as const;
export const VideoExportPreset = {
  Passthrough: 0,
  LowQuality: 1,
  MediumQuality: 2,
  HighestQuality: 3,
  H264_640x480: 4,
  H264_960x540: 5,
  H264_1280x720: 6,
  H264_1920x1080: 7,
  H264_3840x2160: 8,
  HEVC_1920x1080: 9,
  HEVC_3840x2160: 10,
} as const;

const pkg = 'expo-image-picker';
const unavailable = (method: string, reason: string) => mediaUnavailable(pkg, method, reason);
export const getCameraPermissionsAsync = () => mediaPermission(pkg, 'scope.camera', 'cameraAuthorized');
export const requestCameraPermissionsAsync = () => mediaPermission(pkg, 'scope.camera', 'cameraAuthorized', true);
export function getMediaLibraryPermissionsAsync(writeOnly = false) {
  if (!writeOnly)
    return Promise.reject(
      unavailable(
        'getMediaLibraryPermissionsAsync',
        'photo library read access has no equivalent WeChat permission; scope.writePhotosAlbum is write-only',
      ),
    );
  return mediaPermission(pkg, 'scope.writePhotosAlbum');
}
export function requestMediaLibraryPermissionsAsync(writeOnly = false) {
  if (!writeOnly)
    return Promise.reject(
      unavailable(
        'requestMediaLibraryPermissionsAsync',
        'photo library read access has no equivalent WeChat permission; scope.writePhotosAlbum is write-only',
      ),
    );
  return mediaPermission(pkg, 'scope.writePhotosAlbum', undefined, true);
}
export function useCameraPermissions(options: { get?: boolean; request?: boolean } = {}) {
  return useMediaPermissions(getCameraPermissionsAsync, requestCameraPermissionsAsync, options);
}
export function useMediaLibraryPermissions(options: { get?: boolean; request?: boolean; writeOnly?: boolean } = {}) {
  const get = useCallback(() => getMediaLibraryPermissionsAsync(options.writeOnly), [options.writeOnly]);
  const request = useCallback(() => requestMediaLibraryPermissionsAsync(options.writeOnly), [options.writeOnly]);
  return useMediaPermissions(get, request, options);
}
export async function getPendingResultAsync(): Promise<never> {
  throw unavailable('getPendingResultAsync', 'Android activity recovery is not supported');
}

function mediaTypesOf(options: Record<string, any>) {
  if (options.mediaTypes === undefined) return ['image'];
  const types = Array.isArray(options.mediaTypes) ? options.mediaTypes : [options.mediaTypes];
  if (!types.length) throw new TypeError('expo-image-picker mediaTypes must not be empty');
  const selected = new Set<string>();
  for (const type of types) {
    if (type === 'livePhotos') throw unavailable('mediaTypes', 'Live Photos and paired video assets are not supported');
    if (type === 'All') {
      selected.add('image');
      selected.add('video');
    } else if (type === 'Images' || type === 'images') selected.add('image');
    else if (type === 'Videos' || type === 'videos') selected.add('video');
    else throw new TypeError('expo-image-picker mediaTypes must contain images or videos');
  }
  return ['image', 'video'].filter((type) => selected.has(type));
}

function selectionOptions(api: any, source: 'album' | 'camera', options: Record<string, any>) {
  const mediaType = mediaTypesOf(options);
  for (const key of ['allowsEditing', 'base64', 'exif', 'orderedSelection', 'legacy', 'shouldDownloadFromNetwork']) {
    if (options[key]) throw unavailable(key, 'this picker option has no equivalent WeChat chooser behavior');
  }
  for (const key of [
    'aspect',
    'shape',
    'videoQuality',
    'videoExportPreset',
    'presentationStyle',
    'preferredAssetRepresentationMode',
    'defaultTab',
  ]) {
    if (options[key] !== undefined)
      throw unavailable(key, 'this picker option has no equivalent WeChat chooser behavior');
  }
  if (
    options.quality !== undefined &&
    (!Number.isFinite(options.quality) || options.quality < 0 || options.quality > 1)
  )
    throw new TypeError('expo-image-picker quality must be between zero and one');
  if (options.quality !== undefined && options.quality !== 1)
    throw unavailable('quality', 'continuous compression quality is not supported');
  if (options.cameraType !== undefined && options.cameraType !== 'back' && options.cameraType !== 'front')
    throw new TypeError('expo-image-picker cameraType must be back or front');
  if (source === 'camera' && options.allowsMultipleSelection)
    throw unavailable('allowsMultipleSelection', 'camera capture supports only one asset');
  const limit = options.selectionLimit ?? 0;
  if (!Number.isInteger(limit) || limit < 0)
    throw new TypeError('expo-image-picker selectionLimit must be a nonnegative integer');
  let count = 1;
  let mixed = false;
  if (source === 'album' && options.allowsMultipleSelection) {
    const version = api.getAppBaseInfo?.()?.SDKVersion;
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version))
      throw unavailable('selectionLimit', 'the installed WeChat base library version is unavailable');
    const [major, minor] = version.split('.').map(Number);
    const modern = major > 2 || (major === 2 && minor >= 25);
    const maximum = modern ? 20 : 9;
    if (limit > maximum)
      throw unavailable('selectionLimit', `the installed base library supports at most ${maximum} assets`);
    count = limit || maximum;
    mixed = mediaType.length === 2;
    if (mixed && !modern) throw unavailable('mediaTypes', 'mixed multi-selection requires base library 2.25.0');
  }
  let maxDuration: number | undefined;
  if (source === 'camera' && mediaType.includes('video')) {
    maxDuration = options.videoMaxDuration;
    if (typeof maxDuration !== 'number' || !Number.isFinite(maxDuration) || maxDuration < 3 || maxDuration > 60)
      throw unavailable(
        'videoMaxDuration',
        'camera video capture requires an explicit limit from 3 to 60 seconds; unlimited recording is not supported',
      );
  }
  return {
    count,
    mediaType: mixed ? ['mix'] : mediaType,
    sourceType: [source],
    sizeType: ['original'],
    ...(source === 'camera' ? { camera: options.cameraType ?? 'back' } : {}),
    ...(maxDuration !== undefined ? { maxDuration } : {}),
  };
}

function infoFor(api: any, file: any, resultType: any) {
  const path = file?.tempFilePath;
  if (typeof path !== 'string' || !path)
    return Promise.reject(new Error('[react-native-weapp] wx.chooseMedia returned an invalid temporary file path'));
  const type = ['image', 'video'].includes(file.fileType)
    ? file.fileType
    : ['image', 'video'].includes(resultType)
      ? resultType
      : null;
  const dimension = (value: any) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
  return new Promise<any>((resolve) => {
    const finish = (info?: any) => {
      const format = typeof info?.type === 'string' ? info.type.toLowerCase() : undefined;
      const mimeType = (
        {
          jpeg: 'image/jpeg',
          jpg: 'image/jpeg',
          png: 'image/png',
          gif: 'image/gif',
          webp: 'image/webp',
          bmp: 'image/bmp',
        } as Record<string, string>
      )[format];
      resolve({
        uri: path,
        assetId: null,
        type,
        fileName: null,
        width: dimension(info?.width ?? file.width),
        height: dimension(info?.height ?? file.height),
        ...(typeof file.size === 'number' && Number.isFinite(file.size) && file.size >= 0
          ? { fileSize: file.size }
          : {}),
        ...(mimeType ? { mimeType } : {}),
        ...(type === 'image' ? { duration: null } : {}),
      });
    };
    if (type === 'image' && typeof api.getImageInfo === 'function')
      api.getImageInfo({ src: path, success: finish, fail: () => finish() });
    else finish();
  });
}

async function launch(source: 'album' | 'camera', options: Record<string, any>) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new TypeError('expo-image-picker options must be an object');
  const api = mediaApi(pkg, 'chooseMedia');
  const selected = selectionOptions(api, source, options);
  return new Promise<any>((resolve, reject) =>
    api.chooseMedia({
      ...selected,
      success(result: any) {
        if (!Array.isArray(result?.tempFiles) || !result.tempFiles.length || result.tempFiles.length > selected.count) {
          reject(new Error('[react-native-weapp] wx.chooseMedia returned an invalid selection'));
          return;
        }
        Promise.all(result.tempFiles.map((file: any) => infoFor(api, file, result.type))).then(
          (assets) => resolve({ canceled: false, assets }),
          reject,
        );
      },
      fail(error: any) {
        const canceled =
          error?.errno === 1 ||
          (error?.errno === undefined && /^chooseMedia:fail cancel(?:led|ed)?$/i.test(error?.errMsg ?? ''));
        if (canceled) resolve({ canceled: true, assets: null });
        else reject(error);
      },
    }),
  );
}

export function launchImageLibraryAsync(options: Record<string, any> = {}) {
  return launch('album', options);
}
export function launchCameraAsync(options: Record<string, any> = {}) {
  return launch('camera', options);
}
export default {
  launchImageLibraryAsync,
  launchCameraAsync,
  getCameraPermissionsAsync,
  requestCameraPermissionsAsync,
  getMediaLibraryPermissionsAsync,
  requestMediaLibraryPermissionsAsync,
  useCameraPermissions,
  useMediaLibraryPermissions,
  getPendingResultAsync,
  MediaTypeOptions,
  CameraType,
  PermissionStatus,
  UIImagePickerPresentationStyle,
  UIImagePickerControllerQualityType,
  UIImagePickerPreferredAssetRepresentationMode,
  VideoExportPreset,
};
