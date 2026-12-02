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
  const types = Array.isArray(options.mediaTypes) ? options.mediaTypes : [options.mediaTypes];
  if (types.includes(MediaTypeOptions.All) || types.includes('all')) return ['image', 'video'];
  const video = types.some((type) => type === MediaTypeOptions.Videos || type === 'videos' || type === MediaType.Video);
  const image = types.some((type) => type === MediaTypeOptions.Images || type === 'images' || type === MediaType.Image || type === 'livePhotos');
  if (video && image) return ['image', 'video'];
  return video ? ['video'] : ['image'];
}

function infoFor(file, resultType) {
  const path = file.tempFilePath ?? file.path ?? '';
  const type = file.fileType === 'video' || (!file.fileType && (resultType === 'video' || /\.(mp4|mov)(?:\?|$)/i.test(path))) ? 'video' : 'image';
  return new Promise((resolve) => {
    const finish = (width = file.width ?? 0, height = file.height ?? 0) => resolve({
      uri: path,
      assetId: null,
      width,
      height,
      type,
      fileName: path.split('/').pop(),
      fileSize: file.size ?? file.fileSize,
      mimeType: mimeOf(path),
      duration: file.duration,
    });
    if (type === 'image' && typeof wx !== 'undefined' && typeof wx.getImageInfo === 'function') {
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
      success: (result) => {
        const files = result.tempFiles ?? [];
        Promise.all(files.map((file) => infoFor(file, result.type)))
          .then((assets) => resolve({ canceled: false, assets }), reject);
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
