import { base64ToBytes } from './base64.js';

export const SaveFormat = { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' };
export const FlipType = { Horizontal: 'horizontal', Vertical: 'vertical' };

function fsManager() {
  if (typeof wx === 'undefined' || typeof wx.getFileSystemManager !== 'function') return null;
  return wx.getFileSystemManager();
}
function imageSize(uri) {
  return new Promise((resolve, reject) => {
    if (typeof wx === 'undefined' || typeof wx.getImageInfo !== 'function') {
      reject(new Error('expo-image-manipulator is not available outside WeChat'));
      return;
    }
    wx.getImageInfo({
      src: uri,
      success: (info) => resolve({ width: info.width, height: info.height }),
      fail: (error) => reject(new Error(error?.errMsg ?? 'failed to read image info')),
    });
  });
}

function createCanvas(width, height) {
  if (typeof wx === 'undefined' || typeof wx.createOffscreenCanvas !== 'function') {
    throw new Error('expo-image-manipulator is not available outside WeChat');
  }
  return wx.createOffscreenCanvas({ type: '2d', width, height });
}
function loadCanvasImage(canvas, uri) {
  return new Promise((resolve, reject) => {
    const image = canvas.createImage();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('expo-image-manipulator failed to load the image'));
    image.src = uri;
  });
}

function dataUrlToFile(dataUrl, format) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const manager = fsManager();
  if (!manager || typeof wx === 'undefined') throw new Error('expo-image-manipulator file output requires WeChat');
  const path = `${wx.env?.USER_DATA_PATH ?? 'wxfile://usr'}/manip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${format === 'png' ? 'png' : format === 'webp' ? 'webp' : 'jpg'}`;
  manager.writeFileSync(path, base64, 'base64');
  return path;
}

export class ImageManipulatorContext {
  constructor(uri) {
    this.uri = uri;
    this.actions = [];
  }
  resize(options) {
    this.actions.push({ type: 'resize', ...options });
    return this;
  }
  crop(options) {
    this.actions.push({ type: 'crop', ...options });
    return this;
  }
  rotate(degrees) {
    this.actions.push({ type: 'rotate', degrees });
    return this;
  }
  flip(direction) {
    this.actions.push({ type: 'flip', direction });
    return this;
  }
  reset() {
    this.actions = [];
    return this;
  }
  async renderAsync() {
    const sourceSize = await imageSize(this.uri);
    if (!this.actions.length) return new ImageRef({ uri: this.uri, ...sourceSize, passthrough: true });
    let canvasWidth = sourceSize.width;
    let canvasHeight = sourceSize.height;
    const passes = [];
    let crop;
    let resize;
    for (const action of this.actions) {
      if (action.type === 'crop') {
        crop = action;
        canvasWidth = action.width;
        canvasHeight = action.height;
      } else if (action.type === 'resize') {
        resize = action;
        if (action.width != null && action.height != null) {
          canvasWidth = action.width;
          canvasHeight = action.height;
        } else if (action.width != null) {
          canvasHeight = Math.round(canvasHeight * (action.width / canvasWidth));
          canvasWidth = action.width;
        } else if (action.height != null) {
          canvasWidth = Math.round(canvasWidth * (action.height / canvasHeight));
          canvasHeight = action.height;
        }
      } else if (action.type === 'rotate' && action.degrees % 180 !== 0) {
        passes.push(['rotate-size', canvasWidth, canvasHeight]);
        [canvasWidth, canvasHeight] = [canvasHeight, canvasWidth];
      }
    }
    const canvas = createCanvas(Math.max(1, Math.round(canvasWidth)), Math.max(1, Math.round(canvasHeight)));
    const context = canvas.getContext('2d');
    const image = await loadCanvasImage(canvas, this.uri);
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    for (const action of this.actions) {
      if (action.type === 'rotate') context.rotate(action.degrees * Math.PI / 180);
      else if (action.type === 'flip') context.scale(action.direction === 'horizontal' ? -1 : 1, action.direction === 'vertical' ? -1 : 1);
    }
    const drawWidth = crop ? crop.width : canvas.width;
    const drawHeight = crop ? crop.height : canvas.height;
    const sx = crop ? crop.originX : 0;
    const sy = crop ? crop.originY : 0;
    const sw = crop ? crop.width : sourceSize.width;
    const sh = crop ? crop.height : sourceSize.height;
    context.drawImage(image, sx, sy, sw, sh, -drawWidth / 2, -drawHeight / 2, resize?.width ?? drawWidth, resize?.height ?? drawHeight);
    context.restore();
    return new ImageRef({ canvas, width: canvas.width, height: canvas.height, uri: this.uri });
  }
}

export class ImageRef {
  constructor({ canvas, width, height, uri, passthrough }) {
    this.canvas = canvas;
    this.width = width;
    this.height = height;
    this.sourceUri = uri;
    this.passthrough = passthrough;
  }
  saveAsync({ format = SaveFormat.JPEG, compress = 1, base64 = false } = {}) {
    if (this.passthrough && !base64) return Promise.resolve({ uri: this.sourceUri, width: this.width, height: this.height });
    const mime = `image/${format === SaveFormat.PNG ? 'png' : format === SaveFormat.WEBP ? 'webp' : 'jpeg'}`;
    let dataUrl;
    if (this.canvas.toDataURL) {
      dataUrl = this.canvas.toDataURL(mime, compress);
    } else {
      throw new Error('expo-image-manipulator canvas does not support toDataURL');
    }
    const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const uri = dataUrlToFile(dataUrl, format);
    return Promise.resolve({ uri, width: this.width, height: this.height, ...(base64 ? { base64: encoded } : {}) });
  }
  release() {}
}

export const ImageManipulator = {
  manipulate(uri) {
    return new ImageManipulatorContext(uri);
  },
};

const legacyActions = {
  resize: 'resize', crop: 'crop', rotate: 'rotate', flip: 'flip',
};
export async function manipulateAsync(uri, actions = [], { format, compress, base64 } = {}) {
  const context = ImageManipulator.manipulate(uri);
  for (const action of actions) {
    for (const [name, value] of Object.entries(action)) {
      if (legacyActions[name]) context[legacyActions[name]](value);
    }
  }
  const rendered = await context.renderAsync();
  return rendered.saveAsync({ format, compress, base64 });
}
export default { ImageManipulator, manipulateAsync, SaveFormat, FlipType };
