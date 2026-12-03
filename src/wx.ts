import { createElement, useContext, useLayoutEffect, useRef } from 'react';
import { PageContext } from './runtime/page-context.js';
import { nativeEvent } from './components/primitives.js';
import { toMiniStyle } from './components/styles.js';
import type { LaunchOptions, LoginOptions, RequestPaymentOptions, ShareMessageEvent, ShareMessageResult, ShareTimelineResult, SubscribeMessageOptions, SubscribeMessageResult, UpdateManager, WeappButtonProps } from '../types/wx.js';

function wxApi() {
  if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__) return undefined;
  return typeof wx === 'undefined' ? undefined : wx;
}

function useShare(kind: 'message' | 'timeline', content: any) {
  const page = useContext(PageContext);
  const latest = useRef(content);
  latest.current = content;
  useLayoutEffect(() => {
    if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__) {
      console.warn(`[react-native-weapp] ${kind === 'message' ? 'useShareMessage' : 'useShareTimeline'} is ignored in Web preview; no WeChat share menu or native forwarding is simulated.`);
      return;
    }
    if (!page || page.weappHolder?.closed) throw new Error('Share hooks require an active Mini Program Page.');
    if (!page.weappShareOptions?.[kind]) throw new Error(`Enable share.${kind} in the build configuration before using this share hook.`);
    const handlers = page.weappShareHandlers[kind];
    const token = Symbol();
    handlers.set(token, (event: any) => typeof latest.current === 'function' ? latest.current(event) : latest.current);
    return () => { handlers.delete(token); };
  }, [page, kind]);
}

export function useShareMessage(content: ShareMessageResult | ((event: ShareMessageEvent) => ShareMessageResult)): void {
  useShare('message', content);
}
export function useShareTimeline(content: ShareTimelineResult | (() => ShareTimelineResult)): void {
  useShare('timeline', content);
}

export function requestSubscribeMessage(options: SubscribeMessageOptions): Promise<SubscribeMessageResult> {
  return new Promise((resolve, reject) => {
    const api = wxApi();
    if (typeof api?.requestSubscribeMessage !== 'function') { reject(new Error('wx.requestSubscribeMessage is unavailable outside a supported WeChat Mini Program.')); return; }
    api.requestSubscribeMessage({ tmplIds: options.tmplIds, success: resolve, fail: reject });
  });
}
export function requestPayment(options: RequestPaymentOptions): Promise<{ errMsg: string }> {
  return new Promise((resolve, reject) => {
    const api = wxApi();
    if (typeof api?.requestPayment !== 'function') { reject(new Error('wx.requestPayment is unavailable outside a supported WeChat Mini Program.')); return; }
    const { timeStamp, nonceStr, package: order, signType, paySign } = options;
    api.requestPayment({ timeStamp, nonceStr, package: order, ...(signType !== undefined && { signType }), paySign, success: resolve, fail: reject });
  });
}

export const LaunchScene = { OTHER: 1000, CHAT: 1007, GROUP_CHAT: 1008, QR_CODE: 1011, MINI_PROGRAM_CODE: 1047, TIMELINE_SINGLE_PAGE: 1154 } as const;
export function getLaunchOptionsSync(): LaunchOptions {
  const api = wxApi();
  if (typeof api?.getLaunchOptionsSync !== 'function') throw new Error('wx.getLaunchOptionsSync is unavailable outside a supported WeChat Mini Program.');
  return api.getLaunchOptionsSync();
}

const updateManagers = new WeakMap<object, UpdateManager>();
export function getUpdateManager(): UpdateManager {
  const api = wxApi();
  if (typeof api?.getUpdateManager !== 'function') throw new Error('wx.getUpdateManager is unavailable outside a supported WeChat Mini Program.');
  const native = api.getUpdateManager();
  if (!native || ['onCheckForUpdate', 'onUpdateReady', 'onUpdateFailed', 'applyUpdate'].some(method => typeof native[method] !== 'function')) throw new Error('wx.UpdateManager does not provide the required native methods.');
  const existing = updateManagers.get(native);
  if (existing) return existing;
  const check = new Map<symbol, (result: { hasUpdate: boolean }) => void>();
  const ready = new Map<symbol, () => void>();
  const failed = new Map<symbol, () => void>();
  const subscribe = <T extends (...args: any[]) => void>(listeners: Map<symbol, T>, callback: T) => {
    const token = Symbol();
    listeners.set(token, callback);
    return { remove: () => { listeners.delete(token); } };
  };
  // UpdateManager has no native off methods; subscriptions remove only local listeners.
  native.onCheckForUpdate((result: { hasUpdate: boolean }) => { for (const [token, callback] of [...check]) if (check.has(token)) callback(result); });
  native.onUpdateReady(() => { for (const [token, callback] of [...ready]) if (ready.has(token)) callback(); });
  native.onUpdateFailed(() => { for (const [token, callback] of [...failed]) if (failed.has(token)) callback(); });
  const manager: UpdateManager = {
    onCheckForUpdate: callback => subscribe(check, callback),
    onUpdateReady: callback => subscribe(ready, callback),
    onUpdateFailed: callback => subscribe(failed, callback),
    applyUpdate: () => native.applyUpdate(),
  };
  updateManagers.set(native, manager);
  return manager;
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
