export const MediaTypeOptions = { All: 'All', Images: 'Images', Videos: 'Videos' };
export const MediaType = { Image: 'image', Video: 'video', LivePhoto: 'livePhoto', PairedVideo: 'pairedVideo' };
export const CameraType = { back: 'back', front: 'front' };
export const UIImagePickerPresentationStyle = { FullScreen: 'fullScreen', Automatic: 'automatic' };
export const UIImagePickerControllerQualityType = { High: 'high', Medium: 'medium', Low: 'low' };
export const VideoQuality = { High: 'high', Medium: 'medium', Low: 'low' };
export const ImagePickerAsset = undefined;

const granted = () => ({ status: 'granted', granted: true, canAskAgain: true, expires: 'never' });
export const requestMediaLibraryPermissionsAsync = () => Promise.resolve(granted());
export const getMediaLibraryPermissionsAsync = () => Promise.resolve(granted());
export const requestCameraPermissionsAsync = () => Promise.resolve(granted());
export const getCameraPermissionsAsync = () => Promise.resolve(granted());

function mimeOf(path) {
  const ext = (path.split('?')[0].split('.').pop() ?? '').toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime' }[ext];
}

function mediaTypesOf(options) {
  const types = options.mediaTypes;
  if (types === MediaTypeOptions.Videos || types === 'videos' || types === MediaType.Video || (Array.isArray(types) && types.every((t) => t === 'video' || t === MediaType.Video))) return ['video'];
  if (types === MediaTypeOptions.All || types === 'all' || (Array.isArray(types) && types.some((t) => t === 'video' || t === MediaType.Video))) return ['image', 'video'];
  return ['image'];
}

function infoFor(file) {
  const path = file.tempFilePath ?? file.path ?? '';
  return new Promise((resolve) => {
    const finish = (width = 0, height = 0) => resolve({
      uri: path,
      assetId: null,
      width,
      height,
      type: file.fileType === 'video' || /\.(mp4|mov)$/i.test(path) ? 'video' : 'image',
      fileName: path.split('/').pop(),
      fileSize: file.size ?? file.fileSize,
      mimeType: mimeOf(path),
      duration: file.duration,
    });
    if (typeof wx !== 'undefined' && typeof wx.getImageInfo === 'function' && !/\.(mp4|mov)$/i.test(path)) {
      wx.getImageInfo({ src: path, success: (info) => finish(info.width, info.height), fail: () => finish() });
    } else finish();
  });
}

function launch(sourceType, options) {
  if (typeof wx === 'undefined' || typeof wx.chooseMedia !== 'function') {
    return Promise.reject(new Error('expo-image-picker is not available outside WeChat'));
  }
  return new Promise((resolve, reject) => {
    wx.chooseMedia({
      count: options.allowsMultipleSelection ? (options.selectionLimit || 9) : 1,
      mediaType: mediaTypesOf(options),
      sourceType: [sourceType],
      sizeType: ['original', 'compressed'],
      success: async (result) => {
        const files = result.tempFiles ?? [];
        resolve({ canceled: false, assets: await Promise.all(files.map(infoFor)) });
      },
      fail: (error) => {
        if (/cancel/i.test(error?.errMsg ?? '')) resolve({ canceled: true, assets: null });
        else reject(new Error(error?.errMsg ?? 'expo-image-picker failed'));
      },
    });
  });
}

export function launchImageLibraryAsync(options = {}) {
  return launch('album', options);
}
export function launchCameraAsync(options = {}) {
  return launch('camera', options);
}
export default {
  launchImageLibraryAsync, launchCameraAsync,
  requestMediaLibraryPermissionsAsync, getMediaLibraryPermissionsAsync, requestCameraPermissionsAsync, getCameraPermissionsAsync,
  MediaTypeOptions, MediaType, CameraType, UIImagePickerPresentationStyle, UIImagePickerControllerQualityType, VideoQuality,
};
