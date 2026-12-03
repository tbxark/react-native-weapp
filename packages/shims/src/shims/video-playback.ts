import { Component, createElement, createRef } from 'react';
import { PageContext, VideoElementContext } from '@react-native-weapp/runtime/runtime/page-context';
import { toMiniStyle } from '@react-native-weapp/components/components/styles';
import { mediaUnavailable } from './media-permissions.js';

export const webVideo = () => typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__;
export const videoUnavailable = (pkg: string, method: string, reason: string) => mediaUnavailable(pkg, method, reason);
export function videoSource(pkg: string, source: any): string {
  if (source == null) return '';
  if (typeof source === 'string' && source.trim()) return source;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const key of Object.keys(source)) {
      if (
        ['uri', 'localUri'].includes(key) ||
        (key === 'useCaching' && source[key] === false) ||
        (key === 'contentType' && source[key] === 'auto')
      )
        continue;
      if (source[key] !== undefined) throw videoUnavailable(pkg, 'source', `${key} has no equivalent implementation`);
    }
    const uri = source.localUri ?? source.uri;
    if (typeof uri === 'string' && uri.trim()) return uri;
  }
  throw videoUnavailable(pkg, 'source', 'a resolved URI is required; numeric assets cannot be resolved');
}
export function finiteVideo(value: any, name: string, min = 0, max = Infinity) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new TypeError(`${name} must be a finite number between ${min} and ${max}`);
}
function wxVideo(pkg: string) {
  if (
    webVideo() ||
    typeof wx === 'undefined' ||
    typeof wx.createVideoContext !== 'function' ||
    (typeof wx.getAppBaseInfo !== 'function' && typeof wx.getSystemInfoSync !== 'function')
  )
    throw videoUnavailable(pkg, 'Video', 'wx.createVideoContext and a known base library version are required');
  const version = (typeof wx.getAppBaseInfo === 'function' ? wx.getAppBaseInfo() : wx.getSystemInfoSync())?.SDKVersion;
  const parts = typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : [];
  if (!parts.length || parts[0] < 2 || (parts[0] === 2 && parts[1] < 12))
    throw videoUnavailable(pkg, 'Video', 'base library 2.12.0+ is required for metadata and seek completion');
  return wx;
}
let nextSurface = 0;
let nextPlayer = 0;
const publicEvents = new Set([
  'statusChange',
  'playingChange',
  'timeUpdate',
  'playToEnd',
  'sourceChange',
  'mutedChange',
]);

export class VideoPlayback {
  readonly id = ++nextPlayer;
  readonly pkg: string;
  source: any;
  uri = '';
  revision = 0;
  released = false;
  loaded = false;
  status = 'idle';
  playing = false;
  position = 0;
  duration = 0;
  width = 0;
  height = 0;
  error: any;
  shouldPlay = false;
  loopValue = false;
  mutedValue = false;
  rateValue = 1;
  interval = 0;
  private lastTime = -Infinity;
  private listeners = new Map<string, Set<(payload: any) => void>>();
  private binding: any;
  private pending: any;
  private seekIntent: number | undefined;
  private fullscreen: boolean | undefined;
  private playRequest = 0;

  constructor(pkg: string, source: any) {
    this.pkg = pkg;
    this.source = source;
    this.uri = videoSource(pkg, source);
    this.status = this.uri ? 'loading' : 'idle';
  }
  assertOpen() {
    if (this.released) throw videoUnavailable(this.pkg, 'player', 'player was released');
  }
  addListener(name: string, listener: (payload: any) => void) {
    this.assertOpen();
    if (!publicEvents.has(name))
      throw videoUnavailable(
        this.pkg,
        'addListener',
        `${name} is unavailable; track enumeration, sourceLoad and playback-rate acknowledgments are not exposed by wx video`,
      );
    return this.subscribe(name, listener);
  }
  subscribe(name: string, listener: (payload: any) => void) {
    if (typeof listener !== 'function') throw new TypeError('A media listener must be a function');
    let entries = this.listeners.get(name);
    if (!entries) this.listeners.set(name, (entries = new Set()));
    entries.add(listener);
    return { remove: () => entries!.delete(listener) };
  }
  removeAllListeners(name?: string) {
    if (name) this.listeners.delete(name);
    else for (const name of publicEvents) this.listeners.delete(name);
  }
  emit(name: string, value?: any) {
    for (const listener of [...(this.listeners.get(name) ?? [])]) {
      try {
        listener(value);
      } catch (error) {
        console.error(error);
      }
    }
  }
  changed(type?: string) {
    this.emit('update', type);
  }
  private setStatus(status: string) {
    if (status === this.status) return;
    const oldStatus = this.status;
    this.status = status;
    this.emit('statusChange', {
      status,
      oldStatus,
      ...(status === 'error' && {
        error: { message: this.error?.errMsg ?? this.error?.message ?? String(this.error) },
      }),
    });
  }
  private setPlaying(isPlaying: boolean) {
    if (isPlaying === this.playing) return;
    const oldIsPlaying = this.playing;
    this.playing = isPlaying;
    this.emit('playingChange', { isPlaying, oldIsPlaying });
  }
  setLoop(value: boolean) {
    this.assertOpen();
    if (typeof value !== 'boolean') throw new TypeError('loop must be a boolean');
    this.loopValue = value;
    this.emit('render');
  }
  setMuted(value: boolean) {
    this.assertOpen();
    if (typeof value !== 'boolean') throw new TypeError('muted must be a boolean');
    const oldMuted = this.mutedValue;
    this.mutedValue = value;
    this.emit('render');
    if (oldMuted !== value) this.emit('mutedChange', { muted: value, oldMuted });
  }
  setRate(value: number) {
    this.assertOpen();
    finiteVideo(value, 'playbackRate', 0.5, 2);
    if (!webVideo() && ![0.5, 0.8, 1, 1.25, 1.5, 2].includes(value))
      throw videoUnavailable(
        this.pkg,
        'playbackRate',
        'wx supports only 0.5, 0.8, 1, 1.25, 1.5 and 2 at the required version',
      );
    if (this.loaded) this.command('playbackRate', value);
    this.rateValue = value;
  }
  bind(surface: any, node: any, page: any, elementFor: any) {
    this.assertOpen();
    if (this.binding?.surface !== surface && this.binding)
      throw videoUnavailable(this.pkg, 'VideoView', 'one player can be bound to only one visible view');
    if (this.binding?.node === node) return;
    this.binding = { surface, node, page, elementFor, context: null };
    this.owner();
  }
  unbind(surface: any) {
    if (this.binding?.surface !== surface) return;
    const context = this.binding.context;
    this.binding = undefined;
    this.cancel(videoUnavailable(this.pkg, 'Video', 'video view was unmounted'));
    if (context) {
      try {
        context.pause();
      } catch {}
    }
    this.loaded = false;
    this.position = this.duration = this.width = this.height = 0;
    this.fullscreen = undefined;
    this.lastTime = -Infinity;
    this.setPlaying(false);
    this.setStatus(this.uri ? 'loading' : 'idle');
    this.changed();
  }
  private owner() {
    const binding = this.binding;
    if (!binding || !binding.node || binding.node.root.closed)
      throw videoUnavailable(this.pkg, 'Video', 'a mounted video view is required');
    for (let item = binding.node; !item.isContainer; item = item.parent) {
      if (!item.parent || item.hidden) throw videoUnavailable(this.pkg, 'Video', 'video is hidden or detached');
    }
    if (webVideo()) {
      if (!binding.elementFor || binding.elementFor(binding.node.id)?.tagName !== 'VIDEO')
        throw videoUnavailable(this.pkg, 'Video', 'mountDom must own the video element');
    } else {
      wxVideo(this.pkg);
      if (binding.node.root.owners.get(binding.node.id) !== 0)
        throw videoUnavailable(this.pkg, 'Video', 'video must be in the Page, outside rn-segment');
      if (!binding.page || typeof getCurrentPages !== 'function' || getCurrentPages().at(-1) !== binding.page)
        throw videoUnavailable(this.pkg, 'Video', 'video belongs to an inactive or unavailable Page');
    }
    return binding;
  }
  private context() {
    this.assertOpen();
    const binding = this.owner();
    if (!binding.context) {
      if (webVideo()) {
        const el = binding.elementFor(binding.node.id);
        binding.context = {
          play: () => el.play(),
          pause: () => el.pause(),
          seek: (position: number) => {
            el.currentTime = position;
          },
          playbackRate: (rate: number) => {
            el.playbackRate = rate;
          },
          requestFullScreen: () => {
            if (!el.requestFullscreen)
              throw videoUnavailable(this.pkg, 'enterFullscreen', 'HTML fullscreen is unavailable');
            return el.requestFullscreen();
          },
          exitFullScreen: () => {
            if (!el.ownerDocument.exitFullscreen)
              throw videoUnavailable(this.pkg, 'exitFullscreen', 'HTML fullscreen is unavailable');
            return el.ownerDocument.exitFullscreen();
          },
        };
      } else binding.context = wxVideo(this.pkg).createVideoContext(binding.surface.id);
    }
    return binding.context;
  }
  private command(method: string, value?: any) {
    const context = this.context();
    if (typeof context?.[method] !== 'function')
      throw videoUnavailable(this.pkg, method, `VideoContext.${method} is unavailable`);
    return value === undefined ? context[method]() : context[method](value);
  }
  play() {
    this.assertOpen();
    this.shouldPlay = true;
    if (!this.loaded) return;
    this.runPlay();
  }
  private runPlay() {
    const revision = this.revision;
    const binding = this.binding;
    const request = ++this.playRequest;
    const result = this.command('play');
    if (result?.catch)
      result.catch((error: any) => {
        if (
          request === this.playRequest &&
          this.shouldPlay &&
          revision === this.revision &&
          this.binding === binding &&
          !this.released
        )
          this.event('error', error, revision);
      });
  }
  pause() {
    this.assertOpen();
    this.playRequest++;
    this.shouldPlay = false;
    if (this.loaded) this.command('pause');
  }
  seek(position: number) {
    this.assertOpen();
    finiteVideo(position, 'currentTime');
    if (!this.loaded) this.seekIntent = position;
    else this.command('seek', position);
  }
  async waitCommand(event: string, method: string, value?: any, expected?: boolean) {
    this.assertOpen();
    if (!this.loaded) throw videoUnavailable(this.pkg, method, 'wait for video metadata');
    if (this.pending) throw videoUnavailable(this.pkg, method, 'another media command is pending');
    this.owner();
    if (event === 'fullscreenchange' && this.fullscreen === expected) return;
    const revision = this.revision;
    const binding = this.binding;
    await new Promise<void>((resolve, reject) => {
      const pending = { event, resolve, reject, expected };
      this.pending = pending;
      try {
        const result = this.command(method, value);
        if (result?.catch)
          result.catch((error: any) => {
            if (this.pending === pending) this.cancel(error);
          });
      } catch (error) {
        this.cancel(error);
      }
    });
    this.assertOpen();
    if (this.error) throw this.error;
    if (this.revision !== revision || this.binding !== binding)
      throw videoUnavailable(this.pkg, method, 'source or view changed after acknowledgment');
  }
  private cancel(error: any) {
    const pending = this.pending;
    this.pending = undefined;
    pending?.reject(error);
    this.emit('cancel', error);
  }
  private complete(type: string, detail: any) {
    const pending = this.pending;
    if (!pending || pending.event !== type || (type === 'fullscreenchange' && detail.fullScreen !== pending.expected))
      return;
    this.pending = undefined;
    pending.resolve();
  }
  replace(source: any) {
    this.assertOpen();
    const uri = videoSource(this.pkg, source);
    const oldSource = this.source;
    this.cancel(videoUnavailable(this.pkg, 'replace', 'source was replaced'));
    this.revision++;
    if (this.binding?.context) {
      try {
        this.binding.context.pause();
      } catch {}
    }
    this.uri = uri;
    this.source = source;
    this.loaded = false;
    this.position = this.duration = this.width = this.height = 0;
    this.error = undefined;
    this.fullscreen = undefined;
    this.seekIntent = undefined;
    this.lastTime = -Infinity;
    this.setPlaying(false);
    this.setStatus(uri ? 'loading' : 'idle');
    this.emit('sourceChange', { source, oldSource });
    this.emit('render');
    this.changed();
  }
  event(type: string, detail: any, revision: number, surface?: any) {
    if (this.released || revision !== this.revision || !this.binding || (surface && this.binding.surface !== surface))
      return;
    if (type === 'error') {
      this.error = detail;
      this.loaded = false;
      this.cancel(detail);
      this.setPlaying(false);
      this.setStatus('error');
    } else if (type === 'loadedmetadata') {
      if (!Number.isFinite(detail.duration) || detail.duration < 0) {
        this.event('error', videoUnavailable(this.pkg, 'metadata', 'video did not return a finite duration'), revision);
        return;
      }
      this.duration = detail.duration;
      this.width = detail.width;
      this.height = detail.height;
      this.loaded = true;
      this.complete(type, detail);
      this.emit('metadata');
      try {
        if (this.rateValue !== 1) this.command('playbackRate', this.rateValue);
        if (this.seekIntent !== undefined) {
          this.command('seek', this.seekIntent);
          this.seekIntent = undefined;
        }
        if (this.shouldPlay) this.runPlay();
      } catch (error) {
        this.event('error', error, revision);
      }
    } else if (type === 'play') {
      this.setPlaying(true);
      this.setStatus('readyToPlay');
      this.complete(type, detail);
    } else if (type === 'pause' || type === 'ended') {
      this.setPlaying(false);
      this.complete(type, detail);
      if (type === 'ended') this.emit('playToEnd');
    } else if (type === 'waiting') {
      this.setStatus('loading');
    } else if (type === 'timeupdate') {
      if (Number.isFinite(detail.currentTime) && detail.currentTime >= 0) this.position = detail.currentTime;
      if (Number.isFinite(detail.duration) && detail.duration >= 0) this.duration = detail.duration;
      const now = Date.now();
      if (this.interval > 0 && now - this.lastTime >= this.interval * 1000) {
        this.lastTime = now;
        this.emit('timeUpdate', {
          currentTime: this.position,
          bufferedPosition: -1,
          currentLiveTimestamp: null,
          currentOffsetFromLive: null,
        });
      }
    } else if (type === 'seekcomplete') {
      let position = detail.position;
      if (!webVideo()) {
        const api = wxVideo(this.pkg);
        const platform = (typeof api.getDeviceInfo === 'function' ? api.getDeviceInfo() : api.getSystemInfoSync?.())
          ?.platform;
        if (platform !== 'ios' && platform !== 'android') {
          this.cancel(videoUnavailable(this.pkg, 'seek', 'seek result units require a known iOS or Android platform'));
          return;
        }
        if (platform === 'android') position /= 1000;
      }
      if (!Number.isFinite(position) || position < 0) {
        this.cancel(videoUnavailable(this.pkg, 'seek', 'native seek did not return a valid position'));
        return;
      }
      this.position = position;
      this.complete(type, detail);
    } else if (type === 'fullscreenchange') {
      this.fullscreen = detail.fullScreen;
      this.complete(type, detail);
      this.emit('fullscreen', detail);
    }
    this.changed(type);
  }
  release() {
    if (this.released) return;
    this.released = true;
    this.revision++;
    if (this.binding) this.unbind(this.binding.surface);
    this.cancel(videoUnavailable(this.pkg, 'release', 'player was released'));
    this.listeners.clear();
  }
}

export class VideoSurface extends Component<any, { error?: any; version: number }> {
  static contextType = PageContext;
  declare context: any;
  state = { version: 0, error: undefined as any };
  id = `rnw-video-${++nextSurface}`;
  private node = createRef<any>();
  private subscription: any;
  private elementFor: any;
  private bind() {
    try {
      this.props.player.bind(this, this.node.current, this.context, this.elementFor);
    } catch (error) {
      this.setState({ error });
    }
  }
  componentDidMount() {
    this.subscription = this.props.player.subscribe('render', () =>
      this.setState(({ version }) => ({ version: version + 1 })),
    );
    this.bind();
  }
  componentDidUpdate() {
    if (!this.state.error) this.bind();
  }
  componentWillUnmount() {
    this.subscription?.remove();
    this.props.player.unbind(this);
  }
  render() {
    if (this.state.error) throw this.state.error;
    const {
      player,
      style,
      testID,
      onLayout,
      pointerEvents,
      controls = true,
      contentFit = 'contain',
      poster,
      fullscreen = true,
    } = this.props;
    if (!['contain', 'cover', 'fill'].includes(contentFit))
      throw new TypeError('contentFit must be contain, cover or fill');
    const revision = player.revision;
    const events = Object.fromEntries(
      [
        'loadedmetadata',
        'play',
        'pause',
        'ended',
        'timeupdate',
        'waiting',
        'error',
        'fullscreenchange',
        'seekcomplete',
      ].map((type) => [type, (event: any) => player.event(type, event.detail ?? event, revision, this)]),
    );
    return createElement(VideoElementContext.Consumer, {
      // oxlint-disable-next-line react/no-children-prop -- Consumer uses a render-prop child, not JSX children
      children: (elementFor: any) => {
        this.elementFor = elementFor;
        return createElement('video', {
          key: revision,
          ref: this.node,
          style: toMiniStyle(style),
          testID,
          onLayout,
          pointerEvents,
          attributes: {
            id: this.id,
            src: player.uri,
            controls,
            autoplay: false,
            loop: player.loopValue,
            muted: player.mutedValue,
            'object-fit': contentFit,
            ...(poster && { poster }),
            'show-fullscreen-btn': fullscreen,
            'enable-system-pip': false,
            'show-background-playback-button': false,
            'show-casting-button': false,
          },
          events,
        });
      },
    });
  }
}
