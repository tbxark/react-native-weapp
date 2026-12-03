import { Component, createElement, useEffect, useState } from 'react';
import { toMiniStyle } from '@react-native-weapp/components/components/styles';
import { VideoPlayback, VideoSurface, finiteVideo, videoSource, videoUnavailable } from './video-playback.js';

const pkg = 'expo-video';
const unavailable = (method: string, reason: string) => videoUnavailable(pkg, method, reason);
function validateOptions(options: any) {
  if (options && Object.keys(options).some((key) => options[key] !== undefined))
    throw unavailable('createVideoPlayer', 'native player builder options are unsupported');
}
class Player extends VideoPlayback {
  constructor(source: any, options?: any) {
    validateOptions(options);
    super(pkg, source);
    for (const name of [
      'preservesPitch',
      'audioMixingMode',
      'staysActiveInBackground',
      'showNowPlayingNotification',
      'allowsExternalPlayback',
      'keepScreenOnWhilePlaying',
      'audioTrack',
      'subtitleTrack',
      'videoTrack',
      'availableAudioTracks',
      'availableSubtitleTracks',
      'availableVideoTracks',
      'bufferOptions',
      'seekTolerance',
      'scrubbingModeOptions',
      'isLive',
      'currentLiveTimestamp',
      'currentOffsetFromLive',
      'targetOffsetFromLive',
      'isExternalPlaybackActive',
    ]) {
      Object.defineProperty(this, name, {
        get() {
          throw unavailable(
            name,
            'native audio policy, live timing, track selection and system playback controls have no equivalent implementation',
          );
        },
        set() {
          throw unavailable(
            name,
            'native audio policy, live timing, track selection and system playback controls have no equivalent implementation',
          );
        },
      });
    }
  }
  get currentTime() {
    return this.position;
  }
  set currentTime(value: number) {
    this.seek(value);
  }
  get bufferedPosition() {
    return -1;
  }
  get loop() {
    return this.loopValue;
  }
  set loop(value: boolean) {
    this.setLoop(value);
  }
  get muted() {
    return this.mutedValue;
  }
  set muted(value: boolean) {
    this.setMuted(value);
  }
  get playbackRate() {
    return this.rateValue;
  }
  set playbackRate(value: number) {
    this.setRate(value);
  }
  get volume() {
    return 1;
  }
  set volume(value: number) {
    this.assertOpen();
    finiteVideo(value, 'volume', 0, 1);
    if (value !== 1) throw unavailable('volume', 'wx video exposes mute but not per-player volume');
  }
  get timeUpdateEventInterval() {
    return this.interval;
  }
  set timeUpdateEventInterval(value: number) {
    this.assertOpen();
    finiteVideo(value, 'timeUpdateEventInterval');
    this.interval = value;
  }
  seekBy(seconds: number) {
    finiteVideo(seconds, 'seekBy', -Infinity);
    this.seek(Math.max(0, this.position + seconds));
  }
  replay() {
    this.seek(0);
    this.play();
  }
  async replaceAsync(source: any) {
    this.replace(source);
  }
  async generateThumbnailsAsync(): Promise<never> {
    throw unavailable('generateThumbnailsAsync', 'native thumbnail extraction is unsupported');
  }
}
export function createVideoPlayer(source: any, options?: any) {
  return new Player(source, options);
}
export function useVideoPlayer(source: any, setup?: (player: any) => void, options?: any) {
  videoSource(pkg, source);
  validateOptions(options);
  const [player] = useState(() => {
    const player = createVideoPlayer(source, options);
    try {
      setup?.(player);
    } catch (error) {
      player.release();
      throw error;
    }
    return player;
  });
  const sourceKey = JSON.stringify(source);
  useEffect(() => {
    if (JSON.stringify(player.source) !== sourceKey) player.replace(source);
  }, [player, sourceKey]);
  useEffect(() => () => player.release(), [player]);
  return player;
}
export class VideoView extends Component<any> {
  private player() {
    if (!(this.props.player instanceof Player))
      throw unavailable('VideoView', 'a player created by createVideoPlayer or useVideoPlayer is required');
    return this.props.player;
  }
  async enterFullscreen() {
    await this.player().waitCommand('fullscreenchange', 'requestFullScreen', {}, true);
  }
  async exitFullscreen() {
    await this.player().waitCommand('fullscreenchange', 'exitFullScreen', undefined, false);
  }
  async startPictureInPicture(): Promise<never> {
    throw unavailable('startPictureInPicture', 'system PiP is not equivalent to Expo PiP');
  }
  async stopPictureInPicture(): Promise<never> {
    throw unavailable('stopPictureInPicture', 'system PiP is not equivalent to Expo PiP');
  }
  private subscriptions: any[] = [];
  componentDidMount() {
    if (!this.props.player) return;
    this.subscriptions.push(
      this.player().subscribe('fullscreen', ({ fullScreen }: any) => {
        if (fullScreen) this.props.onFullscreenEnter?.();
        else this.props.onFullscreenExit?.();
      }),
    );
  }
  componentDidUpdate(previous: any) {
    if (previous.player === this.props.player) return;
    for (const subscription of this.subscriptions) subscription.remove();
    this.subscriptions = [];
    this.componentDidMount();
  }
  componentWillUnmount() {
    for (const subscription of this.subscriptions) subscription.remove();
  }
  render() {
    const {
      player,
      style,
      testID,
      nativeID,
      onLayout,
      pointerEvents,
      nativeControls = true,
      contentFit = 'contain',
      fullscreenOptions,
      allowsPictureInPicture = false,
      startsPictureInPictureAutomatically = false,
    } = this.props;
    for (const name of [
      'onFirstFrameRender',
      'onPictureInPictureStart',
      'onPictureInPictureStop',
      'contentPosition',
      'surfaceType',
      'crossOrigin',
      'useExoShutter',
      'useWebAudio',
      'allowsVideoFrameAnalysis',
      'children',
    ]) {
      if (this.props[name] !== undefined) throw unavailable('VideoView', `${name} has no equivalent implementation`);
    }
    if (allowsPictureInPicture || startsPictureInPictureAutomatically)
      throw unavailable('VideoView', 'PiP is unsupported');
    if (
      fullscreenOptions &&
      Object.keys(fullscreenOptions).some((key) => key !== 'enable' && fullscreenOptions[key] !== undefined)
    )
      throw unavailable('VideoView', 'fullscreen orientation and native presentation options are unsupported');
    if (typeof nativeControls !== 'boolean') throw new TypeError('nativeControls must be a boolean');
    if (player == null) return createElement('view', { style: toMiniStyle(style), testID, onLayout, pointerEvents });
    this.player().assertOpen();
    return createElement(VideoSurface, {
      key: player.id,
      player,
      style,
      testID: testID ?? nativeID,
      onLayout,
      pointerEvents,
      controls: nativeControls,
      contentFit,
      fullscreen: fullscreenOptions?.enable ?? true,
    });
  }
}
export function isPictureInPictureSupported() {
  return false;
}
export async function clearVideoCacheAsync(): Promise<never> {
  throw unavailable('clearVideoCacheAsync', 'native persistent video caching is unsupported');
}
export async function setVideoCacheSizeAsync(): Promise<never> {
  throw unavailable('setVideoCacheSizeAsync', 'native persistent video caching is unsupported');
}
export function getCurrentVideoCacheSize(): never {
  throw unavailable('getCurrentVideoCacheSize', 'native persistent video caching is unsupported');
}
export function VideoAirPlayButton(): never {
  throw unavailable('VideoAirPlayButton', 'AirPlay is unsupported');
}
