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
export interface LoginOptions { timeout?: number }
export function WeappButton(props: WeappButtonProps): ReactElement;
export function login(options?: LoginOptions): Promise<string>;
export function checkSession(): Promise<void>;
