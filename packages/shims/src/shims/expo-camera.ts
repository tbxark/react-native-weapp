import { Component, createElement, createRef } from 'react';
import { PageContext } from '@react-native-weapp/runtime/runtime/page-context';
import { toMiniStyle } from '@react-native-weapp/components/components/styles';
import { mediaApi, mediaPermission, mediaUnavailable, useMediaPermissions } from './media-permissions.js';

const pkg = 'expo-camera';
const unavailable = (method: string, reason: string) => mediaUnavailable(pkg, method, reason);
const getCameraPermissionsAsync = () => mediaPermission(pkg, 'scope.camera', 'cameraAuthorized');
const requestCameraPermissionsAsync = () => mediaPermission(pkg, 'scope.camera', 'cameraAuthorized', true);
const getMicrophonePermissionsAsync = () => mediaPermission(pkg, 'scope.record', 'microphoneAuthorized');
const requestMicrophonePermissionsAsync = () => mediaPermission(pkg, 'scope.record', 'microphoneAuthorized', true);
export const useCameraPermissions = (options?: any) =>
  useMediaPermissions(getCameraPermissionsAsync, requestCameraPermissionsAsync, options);
export const useMicrophonePermissions = (options?: any) =>
  useMediaPermissions(getMicrophonePermissionsAsync, requestMicrophonePermissionsAsync, options);

export async function scanFromURLAsync(): Promise<never> {
  throw unavailable('scanFromURLAsync', 'image barcode scanning has no equivalent implementation');
}
export class PictureRef {
  constructor() {
    throw unavailable('PictureRef', 'native image references are not supported');
  }
}
export const PermissionStatus = { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' };
export const Camera = {
  getCameraPermissionsAsync,
  requestCameraPermissionsAsync,
  getMicrophonePermissionsAsync,
  requestMicrophonePermissionsAsync,
  scanFromURLAsync,
};

function cameraApi() {
  const api = mediaApi(pkg, 'createCameraContext', 'getAppBaseInfo', 'canIUse');
  const version = api.getAppBaseInfo()?.SDKVersion;
  const parts = typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : [];
  if (!parts.length || parts[0] < 2 || (parts[0] === 2 && parts[1] < 22) || !api.canIUse('camera')) {
    throw unavailable('CameraView', 'camera support and Mini Program base library 2.22.0+ are required');
  }
  return api;
}
function optionsObject(options: any) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new TypeError('Camera options must be an object');
}
function unsupportedOptions(method: string, options: any, names: string[]) {
  for (const name of names)
    if (options[name] !== undefined && options[name] !== false)
      throw unavailable(method, `${name} has no equivalent implementation`);
}

export class CameraView extends Component<any, { error?: Error }> {
  static contextType = PageContext;
  declare context: any;
  static isModernBarcodeScannerAvailable = false;
  static isDocumentScannerAvailable = false;
  static async isAvailableAsync(): Promise<never> {
    throw unavailable('isAvailableAsync', 'wx cannot probe camera hardware availability');
  }
  static async getAvailableVideoCodecsAsync(): Promise<never> {
    throw unavailable('getAvailableVideoCodecsAsync', 'video codec enumeration is unsupported');
  }
  static async launchScanner(): Promise<never> {
    throw unavailable('launchScanner', 'system barcode scanning is unsupported');
  }
  static async dismissScanner(): Promise<never> {
    throw unavailable('dismissScanner', 'system barcode scanning is unsupported');
  }
  static async scanDocumentAsync(): Promise<never> {
    throw unavailable('scanDocumentAsync', 'document scanning is unsupported');
  }
  static onModernBarcodeScanned(): never {
    throw unavailable('onModernBarcodeScanned', 'system barcode scanning is unsupported');
  }
  state: { error?: Error } = {};
  private node = createRef<any>();
  private camera: any;
  private ready = false;
  private closed = false;
  private pending: any;

  private owner() {
    const node = this.node.current;
    if (!node || this.closed || node.root.closed || node.root.owners.get(node.id) !== 0)
      throw unavailable('CameraView', 'camera must be mounted directly in the Page, outside rn-segment');
    let cameras = 0;
    const visit = (item: any, hidden = false) => {
      hidden ||= item.hidden;
      if (item.type === 'camera' && !hidden) cameras++;
      for (const child of item.children) visit(child, hidden);
    };
    for (const root of node.root.children) visit(root);
    for (let item = node; !item.isContainer; item = item.parent) {
      if (!item.parent || item.hidden) throw unavailable('CameraView', 'camera is hidden or detached');
    }
    if (cameras !== 1) throw unavailable('CameraView', 'only one camera may be mounted per Page');
    if (!this.context || typeof getCurrentPages !== 'function' || getCurrentPages().at(-1) !== this.context)
      throw unavailable('CameraView', 'camera belongs to a different or unavailable active Page');
  }
  private contextFor(method: string) {
    cameraApi();
    this.owner();
    if (!this.ready || !this.camera)
      throw unavailable(method, 'wait for onCameraReady; a stopped camera must be remounted');
    if (typeof this.camera[method] !== 'function') throw unavailable(method, `CameraContext.${method} is unsupported`);
    return this.camera;
  }
  componentDidMount() {
    try {
      this.owner();
    } catch (error: any) {
      this.setState({ error });
    }
  }
  componentWillUnmount() {
    this.closed = true;
    this.invalidate(unavailable('CameraView', 'camera was unmounted'));
  }
  private finish(pending: any, error?: any, result?: any) {
    if (this.pending !== pending) return;
    this.pending = undefined;
    if (error) pending.reject(error);
    else pending.resolve(result);
  }
  private invalidate(error: any) {
    this.ready = false;
    const pending = this.pending;
    if (pending) {
      pending.canceled = true;
      if (pending.kind === 'video' && pending.started && !pending.stopping) {
        try {
          pending.camera.stopRecord({ success() {}, fail() {} });
        } catch {}
      }
      this.finish(pending, error);
    }
    this.camera = undefined;
  }
  private onReady = () => {
    try {
      this.owner();
      if (this.pending) this.invalidate(unavailable('CameraView', 'native camera was reinitialized during capture'));
      this.camera = cameraApi().createCameraContext();
      if (!this.camera) throw unavailable('CameraView', 'wx.createCameraContext returned no context');
      this.ready = true;
    } catch (error: any) {
      this.invalidate(error);
      this.props.onMountError?.({ message: error.message });
      if (!this.props.onMountError) this.setState({ error });
      return;
    }
    this.props.onCameraReady?.();
  };
  private onStopped = (event: any) => {
    const error = event?.detail ?? unavailable('CameraView', 'native camera stopped');
    this.invalidate(error);
    const message = error.errMsg ?? error.message ?? 'Native camera stopped';
    if (this.props.onMountError) this.props.onMountError({ message });
    else this.setState({ error: unavailable('CameraView', message) });
  };
  private attach = (node: any) => {
    if (this.node.current && this.node.current !== node)
      this.invalidate(unavailable('CameraView', 'camera preview changed'));
    this.node.current = node;
  };

  async takePictureAsync(options: any = {}) {
    optionsObject(options);
    unsupportedOptions('takePictureAsync', options, [
      'base64',
      'exif',
      'pictureRef',
      'onPictureSaved',
      'additionalExif',
      'mirror',
      'scale',
      'imageType',
      'isImageMirror',
      'id',
      'fastMode',
      'maxDownsampling',
    ]);
    if (options.shutterSound !== undefined || options.mirror !== undefined)
      throw unavailable(
        'takePictureAsync',
        'shutterSound control and deprecated per-photo mirror are unsupported; use CameraView mirror',
      );
    if (options.skipProcessing !== true)
      throw unavailable(
        'takePictureAsync',
        'skipProcessing: true is required; Expo rotation and preview cropping are not implemented',
      );
    if (options.quality !== undefined && options.quality !== 1)
      throw unavailable('takePictureAsync', 'exact JPEG compression is unsupported');
    if (this.props.mode === 'video') throw unavailable('takePictureAsync', 'CameraView mode must be picture');
    this.contextFor('takePhoto');
    if (!(await getCameraPermissionsAsync()).granted)
      throw unavailable('takePictureAsync', 'camera authorization is not granted');
    const camera = this.contextFor('takePhoto');
    const api = mediaApi(pkg, 'getImageInfo');
    if (this.pending) throw unavailable('takePictureAsync', 'another capture is in progress');
    return new Promise((resolve, reject) => {
      const pending = { kind: 'photo', resolve, reject, camera };
      this.pending = pending;
      try {
        camera.takePhoto({
          quality: 'original',
          selfieMirror: this.props.mirror ?? false,
          success: (result: any) => {
            if (this.pending !== pending) return;
            if (typeof result?.tempImagePath !== 'string' || !result.tempImagePath)
              return this.finish(pending, new Error('CameraContext.takePhoto returned no image path'));
            try {
              api.getImageInfo({
                src: result.tempImagePath,
                success: (info: any) => {
                  if (
                    !Number.isFinite(info?.width) ||
                    info.width <= 0 ||
                    !Number.isFinite(info?.height) ||
                    info.height <= 0
                  )
                    return this.finish(pending, new Error('wx.getImageInfo returned invalid photo dimensions'));
                  const format =
                    info.type === 'jpeg' || info.type === 'jpg' ? 'jpg' : info.type === 'png' ? 'png' : undefined;
                  if (!format)
                    return this.finish(pending, new Error('wx.getImageInfo returned an unsupported photo format'));
                  this.finish(pending, undefined, {
                    uri: result.tempImagePath,
                    width: info.width,
                    height: info.height,
                    format,
                  });
                },
                fail: (error: any) => this.finish(pending, error),
              });
            } catch (error) {
              this.finish(pending, error);
            }
          },
          fail: (error: any) => this.finish(pending, error),
        });
      } catch (error) {
        this.finish(pending, error);
      }
    });
  }
  async recordAsync(options: any = {}) {
    optionsObject(options);
    unsupportedOptions('recordAsync', options, [
      'maxFileSize',
      'codec',
      'mirror',
      'videoBitrate',
      'progressUpdateInterval',
    ]);
    if (options.mirror !== undefined)
      throw unavailable('recordAsync', 'deprecated per-video mirror is unsupported; use CameraView mirror');
    if (!Number.isFinite(options.maxDuration) || options.maxDuration < 1 || options.maxDuration > 300)
      throw unavailable('recordAsync', 'an explicit maxDuration of 1–300 seconds is required');
    if (this.props.mode !== 'video') throw unavailable('recordAsync', 'CameraView mode must be video');
    this.contextFor('startRecord');
    if (!(await getCameraPermissionsAsync()).granted || !(await getMicrophonePermissionsAsync()).granted)
      throw unavailable('recordAsync', 'camera and microphone authorization must be granted');
    const camera = this.contextFor('startRecord');
    if (typeof camera.stopRecord !== 'function')
      throw unavailable('recordAsync', 'CameraContext.stopRecord is unsupported');
    if (this.pending) throw unavailable('recordAsync', 'another capture is in progress');
    return new Promise((resolve, reject) => {
      const pending = {
        kind: 'video',
        resolve,
        reject,
        camera,
        started: false,
        stopping: false,
        stopRequested: false,
        canceled: false,
      };
      this.pending = pending;
      try {
        camera.startRecord({
          timeout: options.maxDuration,
          selfieMirror: this.props.mirror ?? false,
          success: () => {
            pending.started = true;
            if (this.pending !== pending) {
              if (pending.canceled) {
                try {
                  camera.stopRecord({ success() {}, fail() {} });
                } catch {}
              }
            } else if (pending.stopRequested) this.stopRecording();
          },
          timeoutCallback: (result: any) => this.videoResult(pending, result),
          fail: (error: any) => this.finish(pending, error),
        });
      } catch (error) {
        this.finish(pending, error);
      }
    });
  }
  private videoResult(pending: any, result: any) {
    if (typeof result?.tempVideoPath !== 'string' || !result.tempVideoPath)
      this.finish(pending, new Error('CameraContext returned no recorded video path'));
    else this.finish(pending, undefined, { uri: result.tempVideoPath });
  }
  stopRecording() {
    const pending = this.pending;
    if (!pending || pending.kind !== 'video') return;
    this.contextFor('stopRecord');
    pending.stopRequested = true;
    if (!pending.started || pending.stopping) return;
    pending.stopping = true;
    const fail = (error: any) => {
      if (this.pending !== pending) return;
      this.ready = false;
      this.finish(pending, error);
    };
    try {
      pending.camera.stopRecord({ success: (result: any) => this.videoResult(pending, result), fail });
    } catch (error) {
      fail(error);
    }
  }
  getSupportedFeatures() {
    return { isModernBarcodeScannerAvailable: false, toggleRecordingAsyncAvailable: false };
  }
  async getAvailablePictureSizesAsync(): Promise<never> {
    throw unavailable('getAvailablePictureSizesAsync', 'picture size enumeration is unsupported');
  }
  async getAvailableLensesAsync(): Promise<never> {
    throw unavailable('getAvailableLensesAsync', 'lens enumeration is unsupported');
  }
  async pausePreview(): Promise<never> {
    throw unavailable('pausePreview', 'preview pause has no equivalent implementation');
  }
  async resumePreview(): Promise<never> {
    throw unavailable('resumePreview', 'preview resume has no equivalent implementation');
  }
  async toggleRecordingAsync(): Promise<never> {
    throw unavailable('toggleRecordingAsync', 'recording pause/resume is unsupported');
  }

  render() {
    if (this.state.error) throw this.state.error;
    cameraApi();
    if (!this.context) throw unavailable('CameraView', 'CameraView requires a Mini Program Page');
    const {
      facing = 'back',
      flash = 'off',
      enableTorch = false,
      mode = 'picture',
      mirror = false,
      style,
      testID,
      nativeID,
      onLayout,
      pointerEvents,
    } = this.props;
    if (
      !['front', 'back'].includes(facing) ||
      !['off', 'on', 'auto'].includes(flash) ||
      !['picture', 'video'].includes(mode)
    )
      throw new TypeError('Invalid CameraView facing, flash or mode');
    if (typeof mirror !== 'boolean' || typeof enableTorch !== 'boolean')
      throw new TypeError('CameraView mirror and enableTorch must be booleans');
    unsupportedOptions('CameraView', this.props, [
      'autofocus',
      'ratio',
      'pictureSize',
      'videoQuality',
      'videoBitrate',
      'selectedLens',
      'barcodeScannerSettings',
      'onBarcodeScanned',
      'onAvailableLensesChanged',
      'responsiveOrientationWhenOrientationLocked',
      'onResponsiveOrientationChanged',
      'onRecordingProgress',
      'poster',
      'videoStabilizationMode',
    ]);
    if (this.props.animateShutter !== undefined)
      throw unavailable('CameraView', 'animateShutter control is unsupported');
    if (
      this.props.children != null ||
      this.props.mute === true ||
      this.props.active === false ||
      (this.props.zoom != null && this.props.zoom !== 0)
    )
      throw unavailable('CameraView', 'children, mute, active=false and nonzero zoom are unsupported');
    return createElement('camera', {
      key: facing,
      ref: this.attach,
      style: toMiniStyle(style),
      testID: testID ?? nativeID,
      onLayout,
      pointerEvents,
      attributes: { mode: 'normal', 'device-position': facing, flash: enableTorch ? 'torch' : flash },
      events: { initdone: this.onReady, error: this.onStopped, stop: this.onStopped, rendererror: this.onStopped },
    });
  }
}
