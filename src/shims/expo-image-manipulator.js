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
  try {
    manager.writeFileSync(path, base64, 'base64');
  } catch (error) {
    try { manager.unlinkSync?.(path); } catch {}
    throw error;
  }
  return path;
}

function canvasDataUrl(canvas, mime, compress = 1) {
  if (typeof canvas.toDataURL !== 'function') {
    throw new Error('expo-image-manipulator canvas does not support toDataURL');
  }
  const dataUrl = canvas.toDataURL(mime, compress);
  const header = typeof dataUrl === 'string' ? dataUrl.slice(0, dataUrl.indexOf(',')).toLowerCase() : '';
  if (!header.startsWith(`data:${mime};`) || !header.endsWith(';base64')) {
    throw new Error(`expo-image-manipulator canvas does not support ${mime} output`);
  }
  return dataUrl;
}

function intermediateFile(canvas) {
  // Reload a lossless file rather than assuming an offscreen canvas is a valid drawImage source.
  return dataUrlToFile(canvasDataUrl(canvas, 'image/png'), SaveFormat.PNG);
}

function removeIntermediateFile(path) {
  try { fsManager()?.unlinkSync?.(path); } catch { /* best-effort cleanup */ }
}

function outputSize(action, width, height) {
  if (action.type === 'crop') {
    return [Math.max(1, Math.round(action.width)), Math.max(1, Math.round(action.height))];
  }
  if (action.type === 'resize') {
    const newWidth = action.width ?? (action.height != null ? width * action.height / height : width);
    const newHeight = action.height ?? (action.width != null ? height * action.width / width : height);
    return [Math.max(1, Math.round(newWidth)), Math.max(1, Math.round(newHeight))];
  }
  if (action.type === 'rotate') {
    const radians = (action.degrees % 360) * Math.PI / 180;
    const snap = (value) => Math.abs(value) < 1e-10 ? 0 : Math.abs(1 - Math.abs(value)) < 1e-10 ? 1 : Math.abs(value);
    const cos = snap(Math.cos(radians));
    const sin = snap(Math.sin(radians));
    return [Math.max(1, Math.ceil(width * cos + height * sin)), Math.max(1, Math.ceil(width * sin + height * cos))];
  }
  return [width, height];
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
    const actions = this.actions.slice();
    const sourceSize = await imageSize(this.uri);
    if (!actions.length) return new ImageRef({ uri: this.uri, ...sourceSize, passthrough: true });
    let { width, height } = sourceSize;
    let sourceUri = this.uri;
    let temporaryUri;
    let canvas;
    try {
      for (let i = 0; i < actions.length; i += 1) {
        const action = actions[i];
        const [nextWidth, nextHeight] = outputSize(action, width, height);
        canvas = createCanvas(nextWidth, nextHeight);
        const image = await loadCanvasImage(canvas, sourceUri);
        const context = canvas.getContext('2d');
        context.save();
        if (action.type === 'crop') {
          context.drawImage(image, action.originX, action.originY, action.width, action.height, 0, 0, nextWidth, nextHeight);
        } else if (action.type === 'resize') {
          context.drawImage(image, 0, 0, width, height, 0, 0, nextWidth, nextHeight);
        } else {
          context.translate(nextWidth / 2, nextHeight / 2);
          if (action.type === 'rotate') context.rotate(action.degrees * Math.PI / 180);
          if (action.type === 'flip') context.scale(action.direction === 'horizontal' ? -1 : 1, action.direction === 'vertical' ? -1 : 1);
          context.drawImage(image, 0, 0, width, height, -width / 2, -height / 2, width, height);
        }
        context.restore();
        if (temporaryUri) {
          removeIntermediateFile(temporaryUri);
          temporaryUri = undefined;
        }
        width = nextWidth;
        height = nextHeight;
        if (i < actions.length - 1) {
          temporaryUri = intermediateFile(canvas);
          sourceUri = temporaryUri;
        }
      }
    } finally {
      if (temporaryUri) removeIntermediateFile(temporaryUri);
    }
    return new ImageRef({ canvas, width, height, uri: this.uri });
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
  async saveAsync(options = {}) {
    const { format = SaveFormat.JPEG, compress = 1, base64 = false } = options;
    if (this.passthrough && !base64 && options.format == null && options.compress == null) {
      return { uri: this.sourceUri, width: this.width, height: this.height };
    }
    if (!this.canvas) {
      const canvas = createCanvas(this.width, this.height);
      const image = await loadCanvasImage(canvas, this.sourceUri);
      canvas.getContext('2d').drawImage(image, 0, 0, this.width, this.height, 0, 0, this.width, this.height);
      this.canvas = canvas;
    }
    const mime = `image/${format === SaveFormat.PNG ? 'png' : format === SaveFormat.WEBP ? 'webp' : 'jpeg'}`;
    const dataUrl = canvasDataUrl(this.canvas, mime, compress);
    const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const uri = dataUrlToFile(dataUrl, format);
    return { uri, width: this.width, height: this.height, ...(base64 ? { base64: encoded } : {}) };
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
