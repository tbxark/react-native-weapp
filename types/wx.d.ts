import type { ReactElement } from 'react';
import type { NativeEvent, PressEvent, ViewProps } from './index.js';

export type WeappOpenType = 'contact' | 'getPhoneNumber' | 'getUserInfo' | 'chooseAvatar' | 'launchApp' | 'openSetting' | 'share' | 'feedback'
  | 'getPhoneNumber|agreePrivacyAuthorization' | 'getUserInfo|agreePrivacyAuthorization';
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
  onPress?: (event: PressEvent) => void;
  onGetPhoneNumber?: (event: NativeEvent<PhoneNumberCredential>) => void;
  onGetUserInfo?: (event: NativeEvent<UserInfoCredential>) => void;
  onChooseAvatar?: (event: NativeEvent<{ avatarUrl: string }>) => void;
  onContact?: (event: NativeEvent<{ path?: string; query?: Record<string, string> }>) => void;
  onLaunchApp?: (event: NativeEvent<Record<string, unknown>>) => void;
  onOpenSetting?: (event: NativeEvent<Record<string, unknown>>) => void;
  onError?: (event: NativeEvent<{ errMsg: string; [key: string]: unknown }>) => void;
}
export interface ShareMessageEvent {
  from: 'button' | 'menu';
  target?: { id?: string; dataset?: Record<string, unknown>; [key: string]: unknown };
  webViewUrl?: string;
}
export interface ShareMessageContent { title?: string; path?: string; imageUrl?: string }
export interface ShareMessageResult extends ShareMessageContent { promise?: Promise<ShareMessageContent> }
export interface ShareTimelineContent { title?: string; query?: string; imageUrl?: string }
export interface ShareTimelineResult extends ShareTimelineContent { promise?: Promise<ShareTimelineContent> }
export function useShareMessage(content: ShareMessageResult | ((event: ShareMessageEvent) => ShareMessageResult)): void;
export function useShareTimeline(content: ShareTimelineResult | (() => ShareTimelineResult)): void;
export interface SubscribeMessageOptions { tmplIds: string[] }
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
export interface UpdateSubscription { remove(): void }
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
export interface LoginOptions { timeout?: number }
export function WeappButton(props: WeappButtonProps): ReactElement;
export function login(options?: LoginOptions): Promise<string>;
export function checkSession(): Promise<void>;
