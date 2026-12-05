import { createElement, useContext, useLayoutEffect, useRef } from 'react';
import { PageContext } from '@react-native-weapp/runtime/runtime/page-context';
import { hosts } from '@react-native-weapp/host-spec';
import { nativeEvent } from './components/primitives.js';
import { toMiniStyle } from './components/styles.js';
import type {
  LaunchOptions,
  LoginOptions,
  RequestPaymentOptions,
  ShareMessageEvent,
  ShareMessageResult,
  ShareTimelineResult,
  SubscribeMessageOptions,
  SubscribeMessageResult,
  UpdateManager,
  WeappButtonProps,
  WeappCustomComponentProps,
  WeappMapProps,
  WeappNativeProps,
  WeappVideoProps,
  WeappWebViewProps,
} from '../types/wx.js';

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
      console.warn(
        `[react-native-weapp] ${kind === 'message' ? 'useShareMessage' : 'useShareTimeline'} is ignored in Web preview; no WeChat share menu or native forwarding is simulated.`,
      );
      return;
    }
    if (!page || page.weappHolder?.closed) throw new Error('Share hooks require an active Mini Program Page.');
    if (!page.weappShareOptions?.[kind])
      throw new Error(`Enable share.${kind} in the build configuration before using this share hook.`);
    const handlers = page.weappShareHandlers[kind];
    const token = Symbol();
    handlers.set(token, (event: any) =>
      typeof latest.current === 'function' ? latest.current(event) : latest.current,
    );
    return () => {
      handlers.delete(token);
    };
  }, [page, kind]);
}

export function useShareMessage(
  content: ShareMessageResult | ((event: ShareMessageEvent) => ShareMessageResult),
): void {
  useShare('message', content);
}
export function useShareTimeline(content: ShareTimelineResult | (() => ShareTimelineResult)): void {
  useShare('timeline', content);
}

export function requestSubscribeMessage(options: SubscribeMessageOptions): Promise<SubscribeMessageResult> {
  return new Promise((resolve, reject) => {
    const api = wxApi();
    if (typeof api?.requestSubscribeMessage !== 'function') {
      reject(new Error('wx.requestSubscribeMessage is unavailable outside a supported WeChat Mini Program.'));
      return;
    }
    api.requestSubscribeMessage({ tmplIds: options.tmplIds, success: resolve, fail: reject });
  });
}
export function requestPayment(options: RequestPaymentOptions): Promise<{ errMsg: string }> {
  return new Promise((resolve, reject) => {
    const api = wxApi();
    if (typeof api?.requestPayment !== 'function') {
      reject(new Error('wx.requestPayment is unavailable outside a supported WeChat Mini Program.'));
      return;
    }
    const { timeStamp, nonceStr, package: order, signType, paySign } = options;
    api.requestPayment({
      timeStamp,
      nonceStr,
      package: order,
      ...(signType !== undefined && { signType }),
      paySign,
      success: resolve,
      fail: reject,
    });
  });
}

export const LaunchScene = {
  OTHER: 1000,
  CHAT: 1007,
  GROUP_CHAT: 1008,
  QR_CODE: 1011,
  MINI_PROGRAM_CODE: 1047,
  TIMELINE_SINGLE_PAGE: 1154,
} as const;
export function getLaunchOptionsSync(): LaunchOptions {
  const api = wxApi();
  if (typeof api?.getLaunchOptionsSync !== 'function')
    throw new Error('wx.getLaunchOptionsSync is unavailable outside a supported WeChat Mini Program.');
  return api.getLaunchOptionsSync();
}

const updateManagers = new WeakMap<object, UpdateManager>();
export function getUpdateManager(): UpdateManager {
  const api = wxApi();
  if (typeof api?.getUpdateManager !== 'function')
    throw new Error('wx.getUpdateManager is unavailable outside a supported WeChat Mini Program.');
  const native = api.getUpdateManager();
  if (
    !native ||
    ['onCheckForUpdate', 'onUpdateReady', 'onUpdateFailed', 'applyUpdate'].some(
      (method) => typeof native[method] !== 'function',
    )
  )
    throw new Error('wx.UpdateManager does not provide the required native methods.');
  const existing = updateManagers.get(native);
  if (existing) return existing;
  const check = new Map<symbol, (result: { hasUpdate: boolean }) => void>();
  const ready = new Map<symbol, () => void>();
  const failed = new Map<symbol, () => void>();
  const subscribe = <T extends (...args: any[]) => void>(listeners: Map<symbol, T>, callback: T) => {
    const token = Symbol();
    listeners.set(token, callback);
    return {
      remove: () => {
        listeners.delete(token);
      },
    };
  };
  // UpdateManager has no native off methods; subscriptions remove only local listeners.
  native.onCheckForUpdate((result: { hasUpdate: boolean }) => {
    for (const [token, callback] of [...check]) if (check.has(token)) callback(result);
  });
  native.onUpdateReady(() => {
    for (const [token, callback] of [...ready]) if (ready.has(token)) callback();
  });
  native.onUpdateFailed(() => {
    for (const [token, callback] of [...failed]) if (failed.has(token)) callback();
  });
  const manager: UpdateManager = {
    onCheckForUpdate: (callback) => subscribe(check, callback),
    onUpdateReady: (callback) => subscribe(ready, callback),
    onUpdateFailed: (callback) => subscribe(failed, callback),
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
      success(result: { code?: string } | null | undefined) {
        if (typeof result?.code !== 'string' || !result.code) reject(new Error('wx.login returned no login code.'));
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

export function WeappButton({
  children,
  title,
  style,
  testID,
  nativeID,
  pointerEvents,
  onLayout,
  disabled,
  hoverClass = 'button-hover',
  openType,
  lang,
  sessionFrom,
  sendMessageTitle,
  sendMessagePath,
  sendMessageImg,
  showMessageCard,
  appParameter,
  phoneNumberNoQuotaToast,
  onPress,
  onGetPhoneNumber,
  onGetRealtimePhoneNumber,
  onGetUserInfo,
  onChooseAvatar,
  onAgreePrivacyAuthorization,
  onContact,
  onLaunchApp,
  onOpenSetting,
  onError,
}: WeappButtonProps) {
  const handler = (callback: any) => callback && ((event: any) => callback(nativeEvent(event)));
  return createElement(
    'button',
    {
      style: toMiniStyle(style),
      testID: testID ?? nativeID,
      pointerEvents,
      onLayout,
      attributes: {
        disabled,
        'hover-class': hoverClass,
        'open-type': openType,
        lang,
        'session-from': sessionFrom,
        'send-message-title': sendMessageTitle,
        'send-message-path': sendMessagePath,
        'send-message-img': sendMessageImg,
        'show-message-card': showMessageCard,
        'app-parameter': appParameter,
        ...(phoneNumberNoQuotaToast !== undefined && { 'phone-number-no-quota-toast': phoneNumberNoQuotaToast }),
      },
      events: disabled
        ? undefined
        : {
            tap:
              onPress &&
              ((event: any) => {
                const touch = event.changedTouches?.[0];
                onPress(
                  nativeEvent(event, {
                    pageX: touch?.pageX ?? event.detail?.x,
                    pageY: touch?.pageY ?? event.detail?.y,
                  }),
                );
              }),
            getphonenumber: handler(onGetPhoneNumber),
            getrealtimephonenumber: handler(onGetRealtimePhoneNumber),
            getuserinfo: handler(onGetUserInfo),
            chooseavatar: handler(onChooseAvatar),
            agreeprivacyauthorization: handler(onAgreePrivacyAuthorization),
            contact: handler(onContact),
            launchapp: handler(onLaunchApp),
            opensetting: handler(onOpenSetting),
            error: handler(onError),
          },
    },
    children ?? title,
  );
}

function nativeAttribute(value: any, ancestors: Set<object>): any {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    !value ||
    typeof value !== 'object' ||
    (!Array.isArray(value) && Object.prototype.toString.call(value) !== '[object Object]')
  ) {
    throw new TypeError('WeappNative attributes must contain only JSON-compatible values.');
  }
  if (ancestors.has(value)) throw new TypeError('WeappNative attributes must not contain circular values.');
  if (Object.getOwnPropertySymbols(value).length)
    throw new TypeError('WeappNative attributes must not contain symbol keys.');
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return Array.from(value, (item) => nativeAttribute(item, ancestors));
    }
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, nativeAttribute(item, ancestors)]),
    );
  } finally {
    ancestors.delete(value);
  }
}

function renderNativeHost(
  type: 'map' | 'video' | 'web-view',
  { attributes = {}, events = {}, style, testID, nativeID, pointerEvents, onLayout, children }: any,
) {
  if (children != null) throw new TypeError('WeappNative hosts do not support children.');
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes))
    throw new TypeError('WeappNative attributes must be an object.');
  if (!events || typeof events !== 'object' || Array.isArray(events))
    throw new TypeError('WeappNative events must be an object.');
  if (Object.getOwnPropertySymbols(attributes).length || Object.getOwnPropertySymbols(events).length)
    throw new TypeError('WeappNative attributes and events must not contain symbol keys.');
  const allowed = hosts[type];
  const values: Record<string, any> = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (!allowed.attributes?.includes(name)) throw new TypeError(`Unsupported ${type} attribute: ${name}.`);
    if (value !== undefined) values[name] = nativeAttribute(value, new Set());
  }
  const handlers: Record<string, (event: any) => void> = {};
  for (const [name, callback] of Object.entries(events)) {
    if (!allowed.events?.includes(name)) throw new TypeError(`Unsupported ${type} event: ${name}.`);
    if (callback === undefined) continue;
    if (typeof callback !== 'function') throw new TypeError(`WeappNative ${type} event ${name} must be a function.`);
    handlers[name] = (event: any) =>
      callback({ ...nativeEvent(event), ...(event.causedBy !== undefined && { causedBy: event.causedBy }) });
  }
  if (type === 'map' && handlers.regionchange) {
    handlers.begin = handlers.regionchange;
    handlers.end = handlers.regionchange;
  }
  return createElement(type as any, {
    style: toMiniStyle(style),
    testID: testID ?? nativeID,
    pointerEvents,
    onLayout,
    attributes: values,
    events: handlers,
  });
}

export function WeappMap(props: WeappMapProps) {
  return renderNativeHost('map', props);
}

export function WeappVideo(props: WeappVideoProps) {
  return renderNativeHost('video', props);
}

export function WeappWebView(props: WeappWebViewProps) {
  return renderNativeHost('web-view', props);
}

export function WeappNative({ type, ...rest }: WeappNativeProps) {
  if (type !== 'map' && type !== 'video' && type !== 'web-view')
    throw new TypeError('WeappNative type must be map, video, or web-view.');
  return renderNativeHost(type, rest);
}

const declaredCustomHosts: Record<string, { props?: string[]; events?: string[] }> =
  typeof __RN_WEAPP_CUSTOM_HOSTS__ !== 'undefined' && __RN_WEAPP_CUSTOM_HOSTS__ ? __RN_WEAPP_CUSTOM_HOSTS__ : {};

export function WeappCustomComponent({
  tag,
  attributes = {},
  events = {},
  style,
  testID,
  nativeID,
  pointerEvents,
  onLayout,
  children,
}: WeappCustomComponentProps) {
  if (typeof tag !== 'string' || !/^[a-z][a-z0-9-]*$/.test(tag)) {
    throw new TypeError('WeappCustomComponent tag must be a lowercase custom tag name.');
  }
  if (children != null) {
    throw new TypeError('WeappCustomComponent is a leaf component and does not support children.');
  }
  const spec = declaredCustomHosts[tag];
  if (!spec) {
    throw new TypeError(`Unregistered WeChat custom component "${tag}". Declare it under nativeComponents in config.`);
  }
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) {
    throw new TypeError('WeappCustomComponent attributes must be an object.');
  }
  if (!events || typeof events !== 'object' || Array.isArray(events)) {
    throw new TypeError('WeappCustomComponent events must be an object.');
  }
  const values: Record<string, any> = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (spec.props && !spec.props.includes(name)) {
      throw new TypeError(`Unsupported ${tag} attribute: ${name}.`);
    }
    if (value !== undefined) values[name] = nativeAttribute(value, new Set());
  }
  const handlers: Record<string, (event: any) => void> = {};
  for (const [name, callback] of Object.entries(events)) {
    if (spec.events && !spec.events.includes(name)) {
      throw new TypeError(`Unsupported ${tag} event: ${name}.`);
    }
    if (callback === undefined) continue;
    if (typeof callback !== 'function') {
      throw new TypeError(`WeappCustomComponent ${tag} event ${name} must be a function.`);
    }
    handlers[name] = (event: any) => callback(nativeEvent(event));
  }
  return createElement(tag as any, {
    style: toMiniStyle(style),
    testID: testID ?? nativeID,
    pointerEvents,
    onLayout,
    attributes: values,
    events: handlers,
  });
}

export {
  createSharedContext,
  SubNavigator,
  useSubNavigation,
  useSubRoute,
} from '@react-native-weapp/runtime/router/shared';
