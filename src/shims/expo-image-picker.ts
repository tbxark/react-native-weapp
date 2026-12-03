export const MediaTypeOptions = { All: 'All', Images: 'Images', Videos: 'Videos' };
export const MediaType = { Image: 'image', Video: 'video', LivePhoto: 'livePhoto', PairedVideo: 'pairedVideo' };
export const CameraType = { back: 'back', front: 'front' };
export const UIImagePickerPresentationStyle = { FullScreen: 'fullScreen', Automatic: 'automatic' };
export const UIImagePickerControllerQualityType = { High: 'high', Medium: 'medium', Low: 'low' };
export const VideoQuality = { High: 'high', Medium: 'medium', Low: 'low' };
export const ImagePickerAsset: any = undefined;

const granted = () => ({ status: 'granted', granted: true, canAskAgain: true, expires: 'never' });
export const requestMediaLibraryPermissionsAsync = () => Promise.resolve(granted());
export const getMediaLibraryPermissionsAsync = () => Promise.resolve(granted());
export const requestCameraPermissionsAsync = () => Promise.resolve(granted());
export const getCameraPermissionsAsync = () => Promise.resolve(granted());

function mimeOf(path: any) {
  const ext = (path.split('?')[0].split('.').pop() ?? '').toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime' } as Record<string, string>)[ext];
}

function mediaTypesOf(options: any) {
  const types = Array.isArray(options.mediaTypes) ? options.mediaTypes : [options.mediaTypes];
  if (types.includes(MediaTypeOptions.All) || types.includes('all')) return ['image', 'video'];
  const video = types.some((type: any) => type === MediaTypeOptions.Videos || type === 'videos' || type === MediaType.Video);
  const image = types.some((type: any) => type === MediaTypeOptions.Images || type === 'images' || type === MediaType.Image || type === 'livePhotos');
  if (video && image) return ['image', 'video'];
  return video ? ['video'] : ['image'];
}

function infoFor(file: any, resultType: any) {
  const path = file.tempFilePath ?? file.path ?? '';
  const type = file.fileType === 'video' || (!file.fileType && (resultType === 'video' || /\.(mp4|mov)(?:\?|$)/i.test(path))) ? 'video' : 'image';
  return new Promise((resolve: any) => {
    const finish = (width: any = file.width ?? 0, height: any = file.height ?? 0) => resolve({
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
      wx.getImageInfo({ src: path, success: (info: any) => finish(info.width, info.height), fail: () => finish() });
    } else finish();
  });
}

function launch(sourceType: any, options: any) {
  if (typeof wx === 'undefined' || typeof wx.chooseMedia !== 'function') {
    return Promise.reject(new Error('expo-image-picker is not available outside WeChat'));
  }
  return new Promise((resolve: any, reject: any) => {
    wx.chooseMedia({
      count: options.allowsMultipleSelection ? (options.selectionLimit || 9) : 1,
      mediaType: mediaTypesOf(options),
      sourceType: [sourceType],
      sizeType: ['original', 'compressed'],
      success: (result: any) => {
        const files = result.tempFiles ?? [];
        Promise.all(files.map((file: any) => infoFor(file, result.type)))
          .then((assets: any) => resolve({ canceled: false, assets }), reject);
      },
      fail: (error: any) => {
        if (/cancel/i.test(error?.errMsg ?? '')) resolve({ canceled: true, assets: null });
        else reject(new Error(error?.errMsg ?? 'expo-image-picker failed'));
      },
    });
  });
}

export function launchImageLibraryAsync(options: any = {}) {
  return launch('album', options);
}
export function launchCameraAsync(options: any = {}) {
  return launch('camera', options);
}
export default {
  launchImageLibraryAsync, launchCameraAsync,
  requestMediaLibraryPermissionsAsync, getMediaLibraryPermissionsAsync, requestCameraPermissionsAsync, getCameraPermissionsAsync,
  MediaTypeOptions, MediaType, CameraType, UIImagePickerPresentationStyle, UIImagePickerControllerQualityType, VideoQuality,
};
