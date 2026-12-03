import { createElement } from 'react';
import { nativeEvent } from './components/primitives.js';
import { toMiniStyle } from './components/styles.js';
import type { LoginOptions, WeappButtonProps } from '../types/wx.js';

function wxApi() {
  if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__) return undefined;
  return typeof wx === 'undefined' ? undefined : wx;
}

export function login({ timeout }: LoginOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const api = wxApi();
    if (!api?.login) {
      reject(new Error('wx.login is unavailable outside a supported WeChat Mini Program.'));
      return;
    }
    api.login({
      ...(timeout !== undefined && { timeout }),
      success(result: { code?: string }) {
        if (typeof result.code !== 'string' || !result.code) reject(new Error('wx.login returned no login code.'));
        else resolve(result.code);
      },
      fail: reject,
    });
  });
}

export function checkSession(): Promise<void> {
  return new Promise((resolve, reject) => {
    const api = wxApi();
    if (!api?.checkSession) {
      reject(new Error('wx.checkSession is unavailable outside a supported WeChat Mini Program.'));
      return;
    }
    api.checkSession({ success: () => resolve(), fail: reject });
  });
}

export function WeappButton({ children, title, style, testID, nativeID, pointerEvents, onLayout,
  disabled, hoverClass = 'button-hover', openType, lang, sessionFrom, sendMessageTitle, sendMessagePath,
  sendMessageImg, showMessageCard, appParameter, onPress, onGetPhoneNumber, onGetUserInfo,
  onChooseAvatar, onContact, onLaunchApp, onOpenSetting, onError }: WeappButtonProps) {
  const handler = (callback: any) => callback && ((event: any) => callback(nativeEvent(event)));
  return createElement('button', {
    style: toMiniStyle(style), testID: testID ?? nativeID, pointerEvents, onLayout,
    attributes: {
      disabled, 'hover-class': hoverClass, 'open-type': openType, lang, 'session-from': sessionFrom,
      'send-message-title': sendMessageTitle, 'send-message-path': sendMessagePath,
      'send-message-img': sendMessageImg, 'show-message-card': showMessageCard, 'app-parameter': appParameter,
    },
    events: disabled ? undefined : {
      tap: onPress && ((event: any) => {
        const touch = event.changedTouches?.[0];
        onPress(nativeEvent(event, { pageX: touch?.pageX ?? event.detail?.x, pageY: touch?.pageY ?? event.detail?.y }));
      }),
      getphonenumber: handler(onGetPhoneNumber), getuserinfo: handler(onGetUserInfo),
      chooseavatar: handler(onChooseAvatar), contact: handler(onContact), launchapp: handler(onLaunchApp),
      opensetting: handler(onOpenSetting), error: handler(onError),
    },
  }, children ?? title);
}
