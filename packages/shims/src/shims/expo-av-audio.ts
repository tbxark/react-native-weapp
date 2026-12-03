export type AVPlaybackStatusToSet = {
  progressUpdateIntervalMillis?: number;
  positionMillis?: number;
  shouldPlay?: boolean;
  rate?: number;
  shouldCorrectPitch?: boolean;
  volume?: number;
  isMuted?: boolean;
  isLooping?: boolean;
};
export type AVPlaybackStatus =
  | { isLoaded: false; error?: string }
  | {
      isLoaded: true;
      uri: string;
      progressUpdateIntervalMillis: number;
      durationMillis?: number;
      positionMillis: number;
      playableDurationMillis?: number;
      shouldPlay: boolean;
      isPlaying: boolean;
      isBuffering: boolean;
      rate: number;
      shouldCorrectPitch: false;
      volume: number;
      isMuted: boolean;
      audioPan: 0;
      isLooping: boolean;
      didJustFinish: boolean;
    };
export type PlaybackStatusCallback = ((status: AVPlaybackStatus) => void) | null;
export type AVPlaybackSource = string | { uri: string; localUri?: string | null; [key: string]: unknown };

type Event =
  | 'Canplay'
  | 'Play'
  | 'Pause'
  | 'Stop'
  | 'Ended'
  | 'Waiting'
  | 'Seeking'
  | 'Seeked'
  | 'TimeUpdate'
  | 'Error';
type Operation = {
  generation: number;
  canceled?: boolean;
  reason?: unknown;
  waiter?: { event: Event; resolve(): void; reject(error: unknown): void };
};
const events: Event[] = [
  'Canplay',
  'Play',
  'Pause',
  'Stop',
  'Ended',
  'Waiting',
  'Seeking',
  'Seeked',
  'TimeUpdate',
  'Error',
];
const optionKeys = new Set([
  'progressUpdateIntervalMillis',
  'positionMillis',
  'shouldPlay',
  'rate',
  'shouldCorrectPitch',
  'volume',
  'isMuted',
  'isLooping',
]);

function unavailable(method: string, reason: string): Error {
  return Object.assign(new Error(`[react-native-weapp] expo-av.Audio.${method} is unavailable: ${reason}`), {
    code: 'ERR_AV_UNAVAILABLE',
  });
}
function guardWeb() {
  if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__) {
    throw unavailable('Sound', 'Web preview does not access native audio');
  }
}
function nativeApi(): any {
  guardWeb();
  const api = typeof wx === 'undefined' ? undefined : wx;
  if (typeof api?.createInnerAudioContext !== 'function')
    throw unavailable('Sound', 'wx.createInnerAudioContext is not supported');
  return api;
}
function object(value: unknown, name: string): asserts value is Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${name} must be an object`);
}
function number(value: unknown, name: string, min: number, max = Infinity): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${name} must be a finite number`);
  if (value < min || value > max) throw new RangeError(`${name} must be between ${min} and ${max}`);
}
function validateStatus(value: AVPlaybackStatusToSet): AVPlaybackStatusToSet {
  object(value, 'Audio status');
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !optionKeys.has(key))
      throw unavailable('setStatusAsync', `${String(key)} has no equivalent implementation`);
  }
  const status = { ...value };
  for (const key of ['shouldPlay', 'isMuted', 'isLooping', 'shouldCorrectPitch'] as const) {
    if (status[key] !== undefined && typeof status[key] !== 'boolean') throw new TypeError(`${key} must be a boolean`);
  }
  if (status.shouldCorrectPitch === true) throw unavailable('setStatusAsync', 'pitch correction is not supported');
  if (status.positionMillis !== undefined) number(status.positionMillis, 'positionMillis', 0);
  if (status.progressUpdateIntervalMillis !== undefined)
    number(status.progressUpdateIntervalMillis, 'progressUpdateIntervalMillis', 0);
  if (status.volume !== undefined) number(status.volume, 'volume', 0, 1);
  if (status.rate !== undefined) number(status.rate, 'rate', 0.5, 2);
  return status;
}
function localUri(uri: string): boolean {
  return (
    !/^[a-z][a-z\d+.-]*:/i.test(uri) ||
    /^(?:wxfile|wxfs|file):\/\//i.test(uri) ||
    /^http:\/\/(?:usr|tmp|store)(?:\/|$)/i.test(uri)
  );
}
function validateUri(value: unknown): string {
  if (typeof value !== 'string' || !value || value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value))
    throw new TypeError('Audio source URI must be a nonempty valid string');
  if (/^https?:/i.test(value)) {
    const authority = /^https?:\/\/([^/?#]+)(?:[/?#]|$)/i.exec(value)?.[1];
    if (!authority || /[@\\\s]/.test(authority)) throw new TypeError('Audio source URI is invalid');
  } else if (!localUri(value) && !/^cloud:\/\/[^/]+\/.+/i.test(value)) {
    throw unavailable('loadAsync', 'the source URI scheme is unsupported');
  }
  if (/^(?:wxfile|wxfs|file):\/\/$/i.test(value) || value === '/' || value === '.' || value === '..')
    throw new TypeError('Audio source URI has no file');
  return value;
}
function sourceUri(source: AVPlaybackSource, downloadFirst: boolean): string {
  if (typeof downloadFirst !== 'boolean') throw new TypeError('downloadFirst must be a boolean');
  if (typeof source === 'number') throw unavailable('loadAsync', 'numeric assets must be resolved to a real URI first');
  if (typeof source === 'string') return validateUri(source);
  object(source, 'Audio source');
  // Asset metadata does not configure playback. Headers/DRM/extension overrides and unknown options do.
  const keys = new Set([
    'uri',
    'localUri',
    'name',
    'type',
    'hash',
    'width',
    'height',
    'downloaded',
    'downloading',
    '_downloadCallbacks',
  ]);
  for (const key of Reflect.ownKeys(source)) {
    if (typeof key !== 'string' || !keys.has(key))
      throw unavailable('loadAsync', `${String(key)} source option is not supported`);
  }
  const uri = validateUri(source.uri);
  if (source.localUri != null) {
    const resolved = validateUri(source.localUri);
    if (!localUri(resolved)) throw unavailable('loadAsync', 'localUri must identify an actual local asset');
    return resolved;
  }
  if ('localUri' in source && downloadFirst && !localUri(uri)) {
    throw unavailable('loadAsync', 'download the Asset first; native audio cannot promise an asset predownload');
  }
  return uri;
}
function rateSupported(api: any) {
  const legacy =
    typeof api.getSystemInfoSync === 'function' &&
    (typeof api.getAppBaseInfo !== 'function' || typeof api.getDeviceInfo !== 'function')
      ? api.getSystemInfoSync()
      : undefined;
  const version = (typeof api.getAppBaseInfo === 'function' ? api.getAppBaseInfo() : legacy)?.SDKVersion;
  const parts = typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : [];
  const device = typeof api.getDeviceInfo === 'function' ? api.getDeviceInfo() : legacy;
  const sdk = parts.length === 3 && (parts[0] > 2 || (parts[0] === 2 && parts[1] >= 11));
  const android = typeof device?.system === 'string' ? /^Android\s+(\d+)(?:\.|\s|$)/i.exec(device.system) : null;
  if (!sdk || !(device?.platform === 'ios' || (device?.platform === 'android' && android && Number(android[1]) >= 6))) {
    throw unavailable('setRateAsync', 'verified SDK 2.11.0+ and iOS or Android 6+ are required');
  }
}
function errorText(error: any): string {
  return String(error?.errMsg ?? error?.message ?? error);
}
function millis(value: any): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && Number.isFinite(value * 1000)
    ? value * 1000
    : undefined;
}

export class Sound {
  private context: any;
  private api: any;
  private listeners: Array<[Event, (error?: any) => void]> = [];
  private generation = 0;
  private operation?: Operation;
  private loaded = false;
  private uri = '';
  private callback: PlaybackStatusCallback = null;
  private shouldPlay = false;
  private playing = false;
  private buffering = false;
  private muted = false;
  private volume = 1;
  private interval = 500;
  private lastProgress: number | undefined;

  static async createAsync(
    source: AVPlaybackSource,
    initialStatus: AVPlaybackStatusToSet = {},
    onPlaybackStatusUpdate: PlaybackStatusCallback = null,
    downloadFirst = true,
  ) {
    const sound = new Sound();
    sound.setOnPlaybackStatusUpdate(onPlaybackStatusUpdate);
    const status = await sound.loadAsync(source, initialStatus, downloadFirst);
    return { sound, status };
  }

  private status(didJustFinish = false): AVPlaybackStatus {
    if (!this.loaded || !this.context) return { isLoaded: false };
    const context = this.context;
    const position = millis(context.currentTime);
    if (position === undefined || typeof context.paused !== 'boolean' || typeof context.loop !== 'boolean')
      throw unavailable('getStatusAsync', 'native playback state is invalid');
    number(context.volume, 'native volume', 0, 1);
    const rate = context.playbackRate === undefined ? 1 : context.playbackRate;
    number(rate, 'native playbackRate', 0.5, 2);
    const duration = millis(context.duration);
    const buffered = millis(context.buffered);
    return {
      isLoaded: true,
      uri: this.uri,
      progressUpdateIntervalMillis: this.interval,
      positionMillis: position,
      ...(duration === undefined ? {} : { durationMillis: duration }),
      ...(buffered === undefined ? {} : { playableDurationMillis: buffered }),
      shouldPlay: this.shouldPlay,
      isPlaying: this.playing && !context.paused,
      isBuffering: this.buffering,
      rate,
      shouldCorrectPitch: false,
      volume: this.muted ? this.volume : context.volume,
      isMuted: this.muted,
      audioPan: 0,
      isLooping: context.loop,
      didJustFinish,
    };
  }
  private emit(status = this.status()) {
    // A consumer callback cannot strand native promises or prevent resource release.
    try {
      this.callback?.(status);
    } catch (error) {
      console.error('[react-native-weapp] Audio playback status callback failed', error);
    }
  }
  private current(operation: Operation) {
    if (operation.canceled) throw operation.reason;
    if (this.operation !== operation || operation.generation !== this.generation || !this.context)
      throw unavailable('Sound', 'operation was canceled by unload or native failure');
  }
  private acquire(): Operation {
    if (this.operation)
      throw unavailable('Sound', 'overlapping media commands are not supported; await the previous command');
    const operation = { generation: this.generation };
    this.operation = operation;
    return operation;
  }
  private wait(operation: Operation, event: Event, command: () => void): Promise<void> {
    this.current(operation);
    return new Promise((resolve, reject) => {
      operation.waiter = { event, resolve, reject };
      try {
        command();
      } catch (error) {
        if (operation.waiter) {
          operation.waiter = undefined;
          reject(error);
        } else if (this.operation === operation) this.fatal(error);
      }
    });
  }
  private cleanup(reason: unknown): { error?: unknown } {
    // Invalidate BEFORE off/destroy: either may synchronously deliver an old callback.
    ++this.generation;
    const context = this.context;
    const listeners = this.listeners;
    const operation = this.operation;
    this.context = undefined;
    this.api = undefined;
    this.listeners = [];
    this.operation = undefined;
    this.loaded = false;
    this.playing = false;
    this.buffering = false;
    if (operation) {
      operation.canceled = true;
      operation.reason = reason;
      operation.waiter?.reject(reason);
      operation.waiter = undefined;
    }
    const failure: { error?: unknown } = {};
    for (const [event, listener] of listeners) {
      try {
        context[`off${event}`](listener);
      } catch (error) {
        if (!('error' in failure)) failure.error = error;
      }
    }
    if (context && typeof context.destroy === 'function') {
      try {
        context.destroy();
      } catch (error) {
        if (!('error' in failure)) failure.error = error;
      }
    }
    return failure;
  }
  private fatal(error: unknown) {
    this.cleanup(error);
    this.emit({ isLoaded: false, error: errorText(error) });
  }
  private onEvent(event: Event, error: any) {
    if (event === 'Error') {
      this.fatal(error);
      return;
    }
    try {
      if (event === 'Canplay') {
        if (!this.loaded) this.playing = !this.context.paused;
        this.loaded = true;
        this.buffering = false;
      } else if (event === 'Play') {
        this.playing = true;
        this.buffering = false;
      } else if (event === 'Pause' || event === 'Stop' || event === 'Ended') this.playing = false;
      else if (event === 'Waiting') this.buffering = true;
      const status = this.status(event === 'Ended');
      const waiter = this.operation?.waiter;
      if (waiter?.event === event) {
        this.operation!.waiter = undefined;
        waiter.resolve();
      }
      if (event === 'TimeUpdate') {
        if (!this.loaded) return;
        const now = Date.now();
        if (this.lastProgress !== undefined && now - this.lastProgress < this.interval) return;
        this.lastProgress = now;
      }
      this.emit(status);
    } catch (failure) {
      this.fatal(failure);
    }
  }
  private checkProperties(context: any, status: AVPlaybackStatusToSet) {
    if (
      typeof context?.volume !== 'number' ||
      typeof context.loop !== 'boolean' ||
      typeof context.autoplay !== 'boolean' ||
      typeof context.startTime !== 'number'
    )
      throw unavailable('Sound', 'native audio properties are not supported');
    if (status.rate !== undefined && typeof context.playbackRate !== 'number')
      throw unavailable('setRateAsync', 'native playbackRate is not supported');
  }
  private properties(status: AVPlaybackStatusToSet, operation: Operation) {
    const context = this.context;
    if (status.rate !== undefined) {
      context.playbackRate = status.rate;
      this.current(operation);
      if (context.playbackRate !== status.rate)
        throw unavailable('setRateAsync', 'native playbackRate did not accept the requested rate');
    }
    if (status.isLooping !== undefined) {
      context.loop = status.isLooping;
      this.current(operation);
      if (context.loop !== status.isLooping)
        throw unavailable('setIsLoopingAsync', 'native loop did not accept the requested value');
    }
    const muted = status.isMuted ?? this.muted;
    const volume = status.volume ?? (this.muted ? this.volume : context.volume);
    if (status.volume !== undefined || status.isMuted !== undefined) {
      context.volume = muted ? 0 : volume;
      this.current(operation);
      number(context.volume, 'native volume', 0, 1);
      if (context.volume !== (muted ? 0 : volume))
        throw unavailable('setVolumeAsync', 'native volume did not accept the requested value');
      this.volume = muted ? volume : context.volume;
      this.muted = muted;
    }
    if (status.progressUpdateIntervalMillis !== undefined) {
      this.interval = status.progressUpdateIntervalMillis;
      this.lastProgress = undefined;
    }
    if (status.shouldPlay !== undefined) this.shouldPlay = status.shouldPlay;
  }

  async loadAsync(
    source: AVPlaybackSource,
    initialStatus: AVPlaybackStatusToSet = {},
    downloadFirst = true,
  ): Promise<AVPlaybackStatus> {
    const uri = sourceUri(source, downloadFirst);
    const options = validateStatus(initialStatus);
    const api = nativeApi();
    if (options.rate !== undefined) rateSupported(api);
    if (this.loaded || this.context) throw unavailable('loadAsync', 'Sound is already loaded or loading');
    const operation = this.acquire();
    try {
      this.api = api;
      this.context = api.createInnerAudioContext();
      if (!this.context || typeof this.context !== 'object')
        throw unavailable('loadAsync', 'wx.createInnerAudioContext returned no context');
      for (const method of [
        'play',
        'pause',
        'stop',
        'seek',
        'destroy',
        ...events.flatMap((event) => [`on${event}`, `off${event}`]),
      ]) {
        if (typeof this.context[method] !== 'function')
          throw unavailable('loadAsync', `InnerAudioContext.${method} is unsupported`);
      }
      this.checkProperties(this.context, options);
      this.uri = uri;
      this.shouldPlay = false;
      this.muted = false;
      this.volume = 1;
      this.interval = 500;
      this.lastProgress = undefined;
      const context = this.context;
      for (const event of events) {
        const listener = (error?: any) => {
          if (this.generation === operation.generation && this.context === context) this.onEvent(event, error);
        };
        this.listeners.push([event, listener]);
        context[`on${event}`](listener);
        this.current(operation);
      }
      await this.wait(operation, 'Canplay', () => {
        this.properties({ volume: 1, isLooping: false, ...options }, operation);
        context.autoplay = options.shouldPlay ?? false;
        this.current(operation);
        context.startTime = (options.positionMillis ?? 0) / 1000;
        this.current(operation);
        context.src = uri;
      });
      this.current(operation);
      const status = this.status();
      this.operation = undefined;
      return status;
    } catch (error) {
      if (this.operation === operation) this.fatal(error);
      throw error;
    }
  }
  async unloadAsync(): Promise<AVPlaybackStatus> {
    const failure = this.cleanup(unavailable('Sound', 'pending operation canceled by unload'));
    this.shouldPlay = false;
    this.emit({ isLoaded: false });
    if ('error' in failure) throw failure.error;
    return { isLoaded: false };
  }
  async getStatusAsync(): Promise<AVPlaybackStatus> {
    if (this.context) guardWeb();
    const status = this.status();
    this.emit(status);
    return status;
  }
  setOnPlaybackStatusUpdate(callback: PlaybackStatusCallback) {
    if (callback !== null && typeof callback !== 'function')
      throw new TypeError('onPlaybackStatusUpdate must be a function or null');
    this.callback = callback;
    this.emit();
  }

  private async perform(value: AVPlaybackStatusToSet, stop = false): Promise<AVPlaybackStatus> {
    // Validate the complete request and all capabilities before changing even volume or intent.
    const options = validateStatus(value);
    guardWeb();
    if (!this.loaded || !this.context) throw unavailable('setStatusAsync', 'Sound is not loaded');
    if (options.rate !== undefined) rateSupported(this.api);
    this.checkProperties(this.context, options);
    const methods = stop
      ? ['stop']
      : [
          ...(options.positionMillis !== undefined ? ['seek'] : []),
          ...(options.shouldPlay !== undefined ? [options.shouldPlay ? 'play' : 'pause'] : []),
        ];
    for (const method of methods)
      if (typeof this.context[method] !== 'function')
        throw unavailable('setStatusAsync', `InnerAudioContext.${method} is unsupported`);
    const operation = this.acquire();
    try {
      this.properties(options, operation);
      this.current(operation);
      if (stop) await this.wait(operation, 'Stop', () => this.context.stop());
      else {
        if (options.positionMillis !== undefined)
          await this.wait(operation, 'Seeked', () => this.context.seek(options.positionMillis! / 1000));
        this.current(operation);
        if (
          options.shouldPlay !== undefined &&
          (options.positionMillis !== undefined ||
            this.playing !== options.shouldPlay ||
            this.context.paused === options.shouldPlay)
        ) {
          await this.wait(operation, options.shouldPlay ? 'Play' : 'Pause', () =>
            options.shouldPlay ? this.context.play() : this.context.pause(),
          );
        }
      }
      this.current(operation);
      const status = this.status();
      this.operation = undefined;
      this.emit(status);
      return status;
    } catch (error) {
      // Command throws leave event attribution uncertain. Release rather than reuse that context.
      if (this.operation === operation) this.fatal(error);
      throw error;
    }
  }
  setStatusAsync(status: AVPlaybackStatusToSet): Promise<AVPlaybackStatus> {
    return this.perform(status);
  }
  playAsync(): Promise<AVPlaybackStatus> {
    return this.setStatusAsync({ shouldPlay: true });
  }
  pauseAsync(): Promise<AVPlaybackStatus> {
    return this.setStatusAsync({ shouldPlay: false });
  }
  stopAsync(): Promise<AVPlaybackStatus> {
    return this.perform({ shouldPlay: false }, true);
  }
  async replayAsync(status: AVPlaybackStatusToSet = {}): Promise<AVPlaybackStatus> {
    const options = validateStatus(status);
    if (options.positionMillis !== undefined && options.positionMillis !== 0)
      throw new RangeError('Requested position after replay has to be 0');
    return this.setStatusAsync({ ...options, positionMillis: 0, shouldPlay: true });
  }
  async setPositionAsync(positionMillis: number, tolerances?: Record<string, unknown>): Promise<AVPlaybackStatus> {
    if (tolerances !== undefined) {
      object(tolerances, 'seek tolerances');
      if (Reflect.ownKeys(tolerances).length)
        throw unavailable('setPositionAsync', 'seek tolerances are not supported');
    }
    return this.setStatusAsync({ positionMillis });
  }
  async playFromPositionAsync(positionMillis: number, tolerances?: Record<string, unknown>): Promise<AVPlaybackStatus> {
    if (tolerances !== undefined) {
      object(tolerances, 'seek tolerances');
      if (Reflect.ownKeys(tolerances).length)
        throw unavailable('playFromPositionAsync', 'seek tolerances are not supported');
    }
    return this.setStatusAsync({ positionMillis, shouldPlay: true });
  }
  async setRateAsync(
    rate: number,
    shouldCorrectPitch = false,
    pitchCorrectionQuality?: unknown,
  ): Promise<AVPlaybackStatus> {
    if (pitchCorrectionQuality !== undefined)
      throw unavailable('setRateAsync', 'pitchCorrectionQuality is not supported');
    return this.setStatusAsync({ rate, shouldCorrectPitch });
  }
  async setVolumeAsync(volume: number, audioPan?: number): Promise<AVPlaybackStatus> {
    if (audioPan !== undefined) throw unavailable('setVolumeAsync', 'audioPan is not supported');
    return this.setStatusAsync({ volume });
  }
  setIsMutedAsync(isMuted: boolean): Promise<AVPlaybackStatus> {
    return this.setStatusAsync({ isMuted });
  }
  setIsLoopingAsync(isLooping: boolean): Promise<AVPlaybackStatus> {
    return this.setStatusAsync({ isLooping });
  }
  setProgressUpdateIntervalAsync(progressUpdateIntervalMillis: number): Promise<AVPlaybackStatus> {
    return this.setStatusAsync({ progressUpdateIntervalMillis });
  }
  setOnAudioSampleReceived(_callback?: unknown): never {
    throw unavailable('setOnAudioSampleReceived', 'native audio samples are not supported');
  }
  setOnMetadataUpdate(_callback?: unknown): never {
    throw unavailable('setOnMetadataUpdate', 'native audio metadata is not supported');
  }
}

export enum InterruptionModeIOS {
  MixWithOthers = 0,
  DoNotMix = 1,
  DuckOthers = 2,
}
export enum InterruptionModeAndroid {
  DoNotMix = 1,
  DuckOthers = 2,
}
export class Recording {
  constructor() {
    throw unavailable('Recording', 'recording has no corresponding implementation');
  }
  static async createAsync(..._args: unknown[]): Promise<never> {
    throw unavailable('Recording.createAsync', 'recording has no corresponding implementation');
  }
}
export async function getPermissionsAsync(): Promise<never> {
  throw unavailable('getPermissionsAsync', 'recording permissions have no corresponding recording implementation');
}
export async function requestPermissionsAsync(): Promise<never> {
  throw unavailable('requestPermissionsAsync', 'recording permissions have no corresponding recording implementation');
}
export function usePermissions(_options?: unknown): never {
  throw unavailable('usePermissions', 'recording permissions have no corresponding recording implementation');
}
export async function setAudioModeAsync(_mode: unknown): Promise<never> {
  throw unavailable(
    'setAudioModeAsync',
    'global audio session, background, silent-switch and earpiece policies cannot be mapped per instance',
  );
}
export async function setIsEnabledAsync(_enabled: boolean): Promise<never> {
  throw unavailable('setIsEnabledAsync', 'global audio enable/disable is not supported');
}
export const Audio = {
  Sound,
  Recording,
  getPermissionsAsync,
  requestPermissionsAsync,
  usePermissions,
  setAudioModeAsync,
  setIsEnabledAsync,
};
export default Audio;
