import { Component, createElement } from 'react';
import { Audio } from './expo-av-audio.js';
export { InterruptionModeIOS, InterruptionModeAndroid } from './expo-av-audio.js';
import { VideoPlayback, VideoSurface, finiteVideo, videoSource, videoUnavailable } from './video-playback.js';

export { Audio };
export const ResizeMode = { CONTAIN: 'contain', COVER: 'cover', STRETCH: 'stretch' } as const;
export const VideoFullscreenUpdate = {
  PLAYER_WILL_PRESENT: 0,
  PLAYER_DID_PRESENT: 1,
  PLAYER_WILL_DISMISS: 2,
  PLAYER_DID_DISMISS: 3,
} as const;
const pkg = 'expo-av';
const unavailable = (method: string, reason: string) => videoUnavailable(pkg, method, reason);
const statusKeys = [
  'progressUpdateIntervalMillis',
  'positionMillis',
  'shouldPlay',
  'rate',
  'shouldCorrectPitch',
  'volume',
  'isMuted',
  'isLooping',
];
function validateStatus(status: any) {
  if (!status || typeof status !== 'object' || Array.isArray(status))
    throw new TypeError('Playback status must be an object');
  for (const key of Object.keys(status))
    if (!statusKeys.includes(key) && status[key] !== undefined)
      throw unavailable('setStatusAsync', `${key} is unsupported`);
  for (const key of ['progressUpdateIntervalMillis', 'positionMillis'])
    if (status[key] !== undefined) finiteVideo(status[key], key);
  for (const key of ['shouldPlay', 'shouldCorrectPitch', 'isMuted', 'isLooping'])
    if (status[key] !== undefined && typeof status[key] !== 'boolean') throw new TypeError(`${key} must be a boolean`);
  if (status.shouldCorrectPitch) throw unavailable('setStatusAsync', 'pitch correction is unsupported');
  if (status.volume !== undefined) {
    finiteVideo(status.volume, 'volume', 0, 1);
    if (status.volume !== 1) throw unavailable('setStatusAsync', 'wx video supports mute but not per-player volume');
  }
  if (status.rate !== undefined) {
    finiteVideo(status.rate, 'rate', 0.5, 2);
    if (![0.5, 0.8, 1, 1.25, 1.5, 2].includes(status.rate))
      throw unavailable('setStatusAsync', 'unsupported wx video playback rate');
  }
}
export class Video extends Component<any, { version: number; error?: any }> {
  state = { version: 0, error: undefined as any };
  private player: VideoPlayback;
  private subscriptions: any[] = [];
  private callback: any;
  private interval = 500;
  private lastProgress = -Infinity;
  private operation = false;
  constructor(props: any) {
    super(props);
    this.player = new VideoPlayback(pkg, props.source ?? null);
    this.applyConfig(this.propStatus(props));
  }
  private propStatus(props: any) {
    return {
      ...props.status,
      ...Object.fromEntries(statusKeys.filter((key) => props[key] !== undefined).map((key) => [key, props[key]])),
    };
  }
  private applyConfig(status: any) {
    validateStatus(status);
    if (status.progressUpdateIntervalMillis !== undefined) this.interval = status.progressUpdateIntervalMillis;
    if (status.isMuted !== undefined) this.player.setMuted(status.isMuted);
    if (status.isLooping !== undefined) this.player.setLoop(status.isLooping);
    if (status.rate !== undefined) this.player.setRate(status.rate);
    if (status.positionMillis !== undefined) this.player.seek(status.positionMillis / 1000);
    if (status.shouldPlay !== undefined) {
      if (status.shouldPlay) this.player.play();
      else this.player.pause();
    }
  }
  private status(didJustFinish = false): any {
    const player = this.player;
    if (!player.loaded)
      return {
        isLoaded: false,
        ...(player.error && { error: player.error.errMsg ?? player.error.message ?? String(player.error) }),
      };
    return {
      isLoaded: true,
      uri: player.uri,
      progressUpdateIntervalMillis: this.interval,
      durationMillis: player.duration * 1000,
      positionMillis: player.position * 1000,
      shouldPlay: player.shouldPlay,
      isPlaying: player.playing,
      isBuffering: player.status === 'loading',
      rate: player.rateValue,
      shouldCorrectPitch: false,
      volume: 1,
      isMuted: player.mutedValue,
      audioPan: 0,
      isLooping: player.loopValue,
      didJustFinish,
    };
  }
  private publish(didJustFinish = false) {
    const status = this.status(didJustFinish);
    for (const callback of [this.props.onPlaybackStatusUpdate, this.callback]) {
      try {
        callback?.(status);
      } catch (error) {
        console.error(error);
      }
    }
    return status;
  }
  private loadStart() {
    try {
      this.props.onLoadStart?.();
    } catch (error) {
      console.error(error);
    }
  }
  componentDidMount() {
    this.subscriptions = [
      this.player.subscribe('render', () => this.setState(({ version }) => ({ version: version + 1 }))),
      this.player.subscribe('metadata', () => this.props.onLoad?.(this.status())),
      this.player.subscribe('playToEnd', () => this.publish(true)),
      this.player.subscribe('statusChange', ({ status }: any) => {
        if (status === 'error') this.props.onError?.(this.status().error);
      }),
      this.player.subscribe('fullscreen', ({ fullScreen }: any) =>
        this.props.onFullscreenUpdate?.({ fullscreenUpdate: fullScreen ? 1 : 3, status: this.status() }),
      ),
      this.player.subscribe('update', (type: string) => {
        if (type === 'timeupdate') {
          const now = Date.now();
          if (now - this.lastProgress < this.interval) return;
          this.lastProgress = now;
        }
        this.publish();
      }),
    ];
    if (this.player.uri) this.loadStart();
  }
  componentDidUpdate(previous: any) {
    if (videoSource(pkg, previous.source ?? null) !== videoSource(pkg, this.props.source ?? null)) {
      this.player.replace(this.props.source ?? null);
      this.applyConfig(this.propStatus(this.props));
      if (this.player.uri) this.loadStart();
    } else {
      const before = this.propStatus(previous);
      const after = this.propStatus(this.props);
      const changes = Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key]));
      if (Object.keys(changes).length) this.applyConfig(changes);
    }
  }
  componentWillUnmount() {
    for (const subscription of this.subscriptions) subscription.remove();
    this.player.release();
  }
  async getStatusAsync() {
    this.player.assertOpen();
    return this.publish();
  }
  setOnPlaybackStatusUpdate(callback: any) {
    if (callback !== null && typeof callback !== 'function')
      throw new TypeError('A playback status callback must be a function or null');
    this.callback = callback;
    this.publish();
  }
  async loadAsync(source: any, initialStatus: any = {}, downloadFirst = true) {
    validateStatus(initialStatus);
    if (!videoSource(pkg, source)) throw unavailable('loadAsync', 'a resolved nonempty source is required');
    if (typeof downloadFirst !== 'boolean') throw new TypeError('downloadFirst must be a boolean');
    if (this.player.loaded || this.operation)
      throw unavailable('loadAsync', 'unload the previous source before loading');
    this.player.assertOpen();
    this.operation = true;
    try {
      this.player.replace(source);
      const revision = this.player.revision;
      const ready = new Promise<void>((resolve, reject) => {
        const loaded = this.player.subscribe('metadata', () => {
          loaded.remove();
          error.remove();
          closed.remove();
          resolve();
        });
        const error = this.player.subscribe('statusChange', ({ status }: any) => {
          if (status === 'error') {
            loaded.remove();
            error.remove();
            closed.remove();
            reject(this.player.error);
          }
        });
        const closed = this.player.subscribe('cancel', (reason: any) => {
          loaded.remove();
          error.remove();
          closed.remove();
          reject(reason);
        });
      });
      this.applyConfig(initialStatus);
      this.loadStart();
      await ready;
      this.player.assertOpen();
      if (this.player.error) throw this.player.error;
      if (this.player.revision !== revision || !this.player.loaded)
        throw unavailable('loadAsync', 'source or view changed after metadata');
      return this.publish();
    } finally {
      this.operation = false;
    }
  }
  async unloadAsync() {
    this.player.assertOpen();
    this.player.replace(null);
    return this.publish();
  }
  async setStatusAsync(status: any) {
    validateStatus(status);
    this.player.assertOpen();
    if (!this.player.loaded || this.operation)
      throw unavailable('setStatusAsync', 'a loaded video without a pending operation is required');
    this.operation = true;
    try {
      const { shouldPlay, positionMillis, ...config } = status;
      this.applyConfig(config);
      if (positionMillis !== undefined) await this.player.waitCommand('seekcomplete', 'seek', positionMillis / 1000);
      if (shouldPlay !== undefined) {
        this.player.shouldPlay = shouldPlay;
        if (this.player.playing !== shouldPlay)
          await this.player.waitCommand(shouldPlay ? 'play' : 'pause', shouldPlay ? 'play' : 'pause');
      }
      return this.publish();
    } finally {
      this.operation = false;
    }
  }
  playAsync() {
    return this.setStatusAsync({ shouldPlay: true });
  }
  pauseAsync() {
    return this.setStatusAsync({ shouldPlay: false });
  }
  stopAsync() {
    return this.setStatusAsync({ shouldPlay: false, positionMillis: 0 });
  }
  setPositionAsync(positionMillis: number, tolerances?: any) {
    if (tolerances !== undefined)
      return Promise.reject(unavailable('setPositionAsync', 'seek tolerance is unsupported'));
    return this.setStatusAsync({ positionMillis });
  }
  playFromPositionAsync(positionMillis: number, tolerances?: any) {
    if (tolerances !== undefined)
      return Promise.reject(unavailable('playFromPositionAsync', 'seek tolerance is unsupported'));
    return this.setStatusAsync({ positionMillis, shouldPlay: true });
  }
  replayAsync(status: any = {}) {
    if (status.positionMillis !== undefined && status.positionMillis !== 0)
      return Promise.reject(new TypeError('Replay position must be zero'));
    return this.setStatusAsync({ ...status, positionMillis: 0, shouldPlay: true });
  }
  setRateAsync(rate: number, shouldCorrectPitch: boolean, pitchCorrectionQuality?: any) {
    if (pitchCorrectionQuality !== undefined)
      return Promise.reject(unavailable('setRateAsync', 'pitch correction quality is unsupported'));
    return this.setStatusAsync({ rate, shouldCorrectPitch });
  }
  setVolumeAsync(volume: number, audioPan?: number) {
    if (audioPan !== undefined) return Promise.reject(unavailable('setVolumeAsync', 'audio pan is unsupported'));
    return this.setStatusAsync({ volume });
  }
  setIsMutedAsync(isMuted: boolean) {
    return this.setStatusAsync({ isMuted });
  }
  setIsLoopingAsync(isLooping: boolean) {
    return this.setStatusAsync({ isLooping });
  }
  setProgressUpdateIntervalAsync(progressUpdateIntervalMillis: number) {
    return this.setStatusAsync({ progressUpdateIntervalMillis });
  }
  async presentFullscreenPlayer() {
    await this.player.waitCommand('fullscreenchange', 'requestFullScreen', {}, true);
    return this.publish();
  }
  async dismissFullscreenPlayer() {
    await this.player.waitCommand('fullscreenchange', 'exitFullScreen', undefined, false);
    return this.publish();
  }
  setNativeProps(): never {
    throw unavailable('setNativeProps', 'imperative host prop mutation is unsupported');
  }
  render() {
    if (this.state.error) throw this.state.error;
    const {
      style,
      testID,
      nativeID,
      onLayout,
      pointerEvents,
      useNativeControls = false,
      resizeMode = 'contain',
    } = this.props;
    for (const name of [
      'posterStyle',
      'PosterComponent',
      'videoStyle',
      'onReadyForDisplay',
      'scaleX',
      'scaleY',
      'translateX',
      'translateY',
      'rotation',
      'children',
    ])
      if (this.props[name] !== undefined) throw unavailable('Video', `${name} has no equivalent implementation`);
    if (this.props.usePoster || this.props.posterSource !== undefined)
      throw unavailable('Video', 'Expo poster overlays are not equivalent to wx native posters');
    validateStatus(this.propStatus(this.props));
    videoSource(pkg, this.props.source ?? null);
    this.player.assertOpen();
    return createElement(VideoSurface, {
      player: this.player,
      style,
      testID: testID ?? nativeID,
      onLayout,
      pointerEvents,
      controls: useNativeControls,
      contentFit: resizeMode === 'stretch' ? 'fill' : resizeMode,
    });
  }
}
