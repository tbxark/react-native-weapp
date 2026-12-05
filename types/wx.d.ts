import type { ComponentType, ReactElement, ReactNode } from 'react';
import type { NativeEvent, PressEvent, ViewProps } from './index.js';

export type WeappOpenType =
  | 'contact'
  | 'getPhoneNumber'
  | 'getRealtimePhoneNumber'
  | 'getUserInfo'
  | 'chooseAvatar'
  | 'agreePrivacyAuthorization'
  | 'launchApp'
  | 'openSetting'
  | 'share'
  | 'feedback'
  | 'getPhoneNumber|agreePrivacyAuthorization'
  | 'getRealtimePhoneNumber|agreePrivacyAuthorization'
  | 'getUserInfo|agreePrivacyAuthorization';
export interface PhoneNumberCredential {
  errMsg: string;
  code?: string;
  encryptedData?: string;
  iv?: string;
  cloudID?: string;
}
export interface UserInfoCredential {
  errMsg: string;
  userInfo?: Record<string, unknown>;
  rawData?: string;
  signature?: string;
  encryptedData?: string;
  iv?: string;
  cloudID?: string;
}
export interface WeappButtonProps extends ViewProps {
  title?: string;
  disabled?: boolean;
  hoverClass?: string;
  openType?: WeappOpenType;
  lang?: 'en' | 'zh_CN' | 'zh_TW';
  sessionFrom?: string;
  sendMessageTitle?: string;
  sendMessagePath?: string;
  sendMessageImg?: string;
  showMessageCard?: boolean;
  appParameter?: string;
  phoneNumberNoQuotaToast?: boolean;
  onPress?: (event: PressEvent) => void;
  onGetPhoneNumber?: (event: NativeEvent<PhoneNumberCredential>) => void;
  onGetRealtimePhoneNumber?: (event: NativeEvent<PhoneNumberCredential>) => void;
  onGetUserInfo?: (event: NativeEvent<UserInfoCredential>) => void;
  onChooseAvatar?: (event: NativeEvent<{ avatarUrl: string }>) => void;
  onAgreePrivacyAuthorization?: (event: NativeEvent<Record<string, unknown>>) => void;
  onContact?: (event: NativeEvent<{ path?: string; query?: Record<string, string> }>) => void;
  onLaunchApp?: (event: NativeEvent<Record<string, unknown>>) => void;
  onOpenSetting?: (event: NativeEvent<Record<string, unknown>>) => void;
  onError?: (event: NativeEvent<{ errMsg: string; [key: string]: unknown }>) => void;
}
export type WeappNativeValue = string | number | boolean | null | readonly WeappNativeValue[] | WeappNativeObject;
export interface WeappNativeObject {
  readonly [key: string]: WeappNativeValue | undefined;
}
export interface WeappNativeEvent<T = Record<string, unknown>> extends NativeEvent<T> {
  causedBy?: string;
}
export interface WeappNativeMapAttributes {
  id?: string;
  longitude: number;
  latitude: number;
  scale?: number;
  'min-scale'?: number;
  'max-scale'?: number;
  markers?: readonly WeappNativeObject[];
  covers?: readonly WeappNativeObject[];
  polyline?: readonly WeappNativeObject[];
  circles?: readonly WeappNativeObject[];
  controls?: readonly WeappNativeObject[];
  'include-points'?: readonly { latitude: number; longitude: number }[];
  'show-location'?: boolean;
  polygons?: readonly WeappNativeObject[];
  subkey?: string;
  'layer-style'?: number;
  rotate?: number;
  skew?: number;
  'enable-3D'?: boolean;
  'show-compass'?: boolean;
  'show-scale'?: boolean;
  'enable-overlooking'?: boolean;
  'enable-auto-max-overlooking'?: boolean;
  'enable-zoom'?: boolean;
  'enable-scroll'?: boolean;
  'enable-rotate'?: boolean;
  'enable-satellite'?: boolean;
  'enable-traffic'?: boolean;
  'enable-poi'?: boolean;
  'enable-building'?: boolean;
  setting?: WeappNativeObject;
}
export interface WeappNativeVideoAttributes {
  id?: string;
  src?: string;
  duration?: number;
  controls?: boolean;
  'danmu-list'?: readonly WeappNativeObject[];
  'danmu-btn'?: boolean;
  'enable-danmu'?: boolean;
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
  'initial-time'?: number;
  'page-gesture'?: boolean;
  direction?: 0 | 90 | -90;
  'show-progress'?: boolean;
  'show-fullscreen-btn'?: boolean;
  'show-play-btn'?: boolean;
  'show-center-play-btn'?: boolean;
  'enable-progress-gesture'?: boolean;
  'object-fit'?: 'contain' | 'fill' | 'cover';
  poster?: string;
  'show-mute-btn'?: boolean;
  title?: string;
  'play-btn-position'?: 'bottom' | 'center';
  'enable-play-gesture'?: boolean;
  'auto-pause-if-navigate'?: boolean;
  'auto-pause-if-open-native'?: boolean;
  'vslide-gesture'?: boolean;
  'vslide-gesture-in-fullscreen'?: boolean;
  'show-bottom-progress'?: boolean;
  'ad-unit-id'?: string;
  'poster-for-crawler'?: string;
  'show-casting-button'?: boolean;
  'picture-in-picture-mode'?: '' | 'push' | 'pop' | readonly ('push' | 'pop')[];
  'picture-in-picture-show-progress'?: boolean;
  'picture-in-picture-init-position'?: string;
  'enable-system-pip'?: boolean;
  'enable-auto-rotation'?: boolean;
  'show-screen-lock-button'?: boolean;
  'show-snapshot-button'?: boolean;
  'show-background-playback-button'?: boolean;
  'background-poster'?: string;
  'referrer-policy'?: 'origin' | 'no-referrer';
  'is-drm'?: boolean;
  'is-live'?: boolean;
  'provision-url'?: string;
  'certificate-url'?: string;
  'license-url'?: string;
  'preferred-peak-bit-rate'?: number;
}
export interface WeappNativeWebViewAttributes {
  src?: string;
}
export interface WeappNativeMapEvents {
  tap?: (event: WeappNativeEvent<{ latitude?: number; longitude?: number }>) => void;
  markertap?: (event: WeappNativeEvent<{ markerId: number }>) => void;
  labeltap?: (event: WeappNativeEvent<{ markerId: number }>) => void;
  controltap?: (event: WeappNativeEvent<{ controlId: number }>) => void;
  callouttap?: (event: WeappNativeEvent<{ markerId: number }>) => void;
  updated?: (event: WeappNativeEvent) => void;
  regionchange?: (event: WeappNativeEvent) => void;
  poitap?: (event: WeappNativeEvent<{ name: string; latitude: number; longitude: number }>) => void;
  polylinetap?: (event: WeappNativeEvent<{ latitude: number; longitude: number }>) => void;
  abilitysuccess?: (event: WeappNativeEvent) => void;
  abilityfail?: (event: WeappNativeEvent) => void;
  authsuccess?: (event: WeappNativeEvent) => void;
  interpolatepoint?: (event: WeappNativeEvent) => void;
  error?: (event: WeappNativeEvent) => void;
  rendererror?: (event: WeappNativeEvent) => void;
}
export interface WeappNativeVideoEvents {
  loadedmetadata?: (event: WeappNativeEvent<{ duration: number; width: number; height: number }>) => void;
  play?: (event: WeappNativeEvent) => void;
  pause?: (event: WeappNativeEvent) => void;
  ended?: (event: WeappNativeEvent) => void;
  timeupdate?: (event: WeappNativeEvent<{ currentTime: number; duration: number }>) => void;
  waiting?: (event: WeappNativeEvent) => void;
  error?: (event: WeappNativeEvent) => void;
  fullscreenchange?: (event: WeappNativeEvent<{ fullScreen: boolean; direction?: string }>) => void;
  progress?: (event: WeappNativeEvent<{ buffered: number }>) => void;
  controlstoggle?: (event: WeappNativeEvent<{ show: boolean }>) => void;
  enterpictureinpicture?: (event: WeappNativeEvent) => void;
  leavepictureinpicture?: (event: WeappNativeEvent) => void;
  seekcomplete?: (event: WeappNativeEvent<{ position: number }>) => void;
  castinguserselect?: (event: WeappNativeEvent<{ state: 'success' | 'fail' }>) => void;
  castingstatechange?: (event: WeappNativeEvent<{ type: string; state: 'success' | 'fail' }>) => void;
  castinginterrupt?: (event: WeappNativeEvent) => void;
  rendererror?: (event: WeappNativeEvent) => void;
}
export interface WeappNativeWebViewEvents {
  message?: (event: WeappNativeEvent<{ data: unknown[] }>) => void;
  load?: (event: WeappNativeEvent<{ src: string }>) => void;
  error?: (event: WeappNativeEvent<{ url: string; fullUrl: string }>) => void;
}
export interface WeappNativeBaseProps extends Omit<ViewProps, 'children'> {
  children?: never;
}
export type WeappMapProps = WeappNativeBaseProps & {
  attributes: WeappNativeMapAttributes;
  events?: WeappNativeMapEvents;
};
export type WeappVideoProps = WeappNativeBaseProps & {
  attributes?: WeappNativeVideoAttributes;
  events?: WeappNativeVideoEvents;
};
export type WeappWebViewProps = WeappNativeBaseProps & {
  attributes?: WeappNativeWebViewAttributes;
  events?: WeappNativeWebViewEvents;
};
export type WeappNativeProps = WeappNativeBaseProps &
  (
    | { type: 'map'; attributes: WeappNativeMapAttributes; events?: WeappNativeMapEvents }
    | { type: 'video'; attributes?: WeappNativeVideoAttributes; events?: WeappNativeVideoEvents }
    | { type: 'web-view'; attributes?: WeappNativeWebViewAttributes; events?: WeappNativeWebViewEvents }
  );
export type WeappCustomComponentProps = WeappNativeBaseProps & {
  tag: string;
  attributes?: Record<string, unknown>;
  events?: Record<string, (event: WeappNativeEvent) => void>;
};
export function WeappMap(props: WeappMapProps): ReactElement;
export function WeappVideo(props: WeappVideoProps): ReactElement;
export function WeappWebView(props: WeappWebViewProps): ReactElement;
export function WeappNative(props: WeappNativeProps): ReactElement;
export function WeappCustomComponent(props: WeappCustomComponentProps): ReactElement;

export interface ShareMessageEvent {
  from: 'button' | 'menu';
  target?: { id?: string; dataset?: Record<string, unknown>; [key: string]: unknown };
  webViewUrl?: string;
}
export interface ShareMessageContent {
  title?: string;
  path?: string;
  imageUrl?: string;
}
export interface ShareMessageResult extends ShareMessageContent {
  promise?: Promise<ShareMessageContent>;
}
export interface ShareTimelineContent {
  title?: string;
  query?: string;
  imageUrl?: string;
}
export interface ShareTimelineResult extends ShareTimelineContent {
  promise?: Promise<ShareTimelineContent>;
}
export function useShareMessage(content: ShareMessageResult | ((event: ShareMessageEvent) => ShareMessageResult)): void;
export function useShareTimeline(content: ShareTimelineResult | (() => ShareTimelineResult)): void;
export interface SubscribeMessageOptions {
  tmplIds: string[];
}
export type SubscribeMessageResult = { errMsg: string; [templateId: string]: string };
export function requestSubscribeMessage(options: SubscribeMessageOptions): Promise<SubscribeMessageResult>;
export interface RequestPaymentOptions {
  timeStamp: string;
  nonceStr: string;
  package: string;
  signType?: 'MD5' | 'HMAC-SHA256' | 'RSA';
  paySign: string;
}
export function requestPayment(options: RequestPaymentOptions): Promise<{ errMsg: string }>;
export interface UpdateSubscription {
  remove(): void;
}
export interface UpdateManager {
  onCheckForUpdate(listener: (result: { hasUpdate: boolean }) => void): UpdateSubscription;
  onUpdateReady(listener: () => void): UpdateSubscription;
  onUpdateFailed(listener: () => void): UpdateSubscription;
  applyUpdate(): void;
}
export function getUpdateManager(): UpdateManager;
export interface LaunchOptions {
  path: string;
  query: Record<string, string>;
  scene: number;
  shareTicket?: string;
  referrerInfo?: Record<string, unknown>;
  [key: string]: unknown;
}
export function getLaunchOptionsSync(): LaunchOptions;
export const LaunchScene: {
  readonly OTHER: 1000;
  readonly CHAT: 1007;
  readonly GROUP_CHAT: 1008;
  readonly QR_CODE: 1011;
  readonly MINI_PROGRAM_CODE: 1047;
  readonly TIMELINE_SINGLE_PAGE: 1154;
};
export interface LoginOptions {
  timeout?: number;
}
export function WeappButton(props: WeappButtonProps): ReactElement;
export function login(options?: LoginOptions): Promise<string>;
export function checkSession(): Promise<void>;

export interface SharedContext<T> {
  get: () => T;
  set: (next: T | ((previous: T) => T)) => void;
  reset: () => void;
  subscribe: (listener: () => void) => () => void;
  useSharedState: () => [T, (next: T | ((previous: T) => T)) => void];
  useValue: () => T;
  Provider: (props: { value?: T; children?: ReactNode }) => ReactElement | null;
}
export function createSharedContext<T>(initialValue: T | (() => T)): SharedContext<T>;

export interface SubRouteEntry {
  key: string;
  name: string;
  params: Record<string, unknown>;
}
export interface SubNavigationApi {
  current: SubRouteEntry;
  stack: readonly SubRouteEntry[];
  push: (name: string, params?: Record<string, unknown>) => void;
  replace: (name: string, params?: Record<string, unknown>) => void;
  back: () => boolean;
  popToTop: () => void;
  canGoBack: () => boolean;
}
export interface SubNavigatorProps {
  screens?: Record<string, ComponentType<{ route: SubRouteEntry; params: Record<string, unknown> }>>;
  initialRoute?: string;
  initialParams?: Record<string, unknown>;
  renderScreen?: (entry: SubRouteEntry) => ReactElement | null;
}
export function SubNavigator(props: SubNavigatorProps): ReactElement;
export function useSubNavigation(): SubNavigationApi;
export function useSubRoute(): SubRouteEntry;
