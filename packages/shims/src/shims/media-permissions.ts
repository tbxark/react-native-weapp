import { useCallback, useEffect, useRef, useState } from 'react';

export type MediaPermission = {
  status: 'granted' | 'denied' | 'undetermined';
  granted: boolean;
  canAskAgain: boolean;
  expires: 'never';
};

export function mediaUnavailable(pkg: string, method: string, reason: string): Error {
  const error = new Error(`[react-native-weapp] ${pkg}.${method} is unavailable: ${reason}`);
  (error as any).code = (
    {
      'expo-camera': 'ERR_CAMERA_UNAVAILABLE',
      'expo-image-picker': 'ERR_IMAGE_PICKER_UNAVAILABLE',
      'expo-video': 'ERR_VIDEO_UNAVAILABLE',
      'expo-av': 'ERR_AV_UNAVAILABLE',
      'expo-media-library': 'ERR_MEDIA_LIBRARY_UNAVAILABLE',
    } as Record<string, string>
  )[pkg];
  return error;
}

export function mediaApi(pkg: string, ...methods: string[]): any {
  if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__)
    throw mediaUnavailable(pkg, methods[0], 'Web preview does not access camera, microphone or photo library');
  const api = typeof wx === 'undefined' ? undefined : wx;
  for (const method of methods)
    if (typeof api?.[method] !== 'function') throw mediaUnavailable(pkg, method, `wx.${method} is not supported`);
  return api;
}

export async function mediaPermission(
  pkg: string,
  scope: string,
  appField?: string,
  request = false,
): Promise<MediaPermission> {
  const api = mediaApi(
    pkg,
    'getSetting',
    ...(appField ? ['getAppAuthorizeSetting'] : []),
    ...(request ? ['authorize'] : []),
  );
  const read = async () => {
    const scopeValue = await new Promise<boolean | undefined>((resolve, reject) =>
      api.getSetting({
        success(result: any) {
          const settings = result?.authSetting;
          const value = settings?.[scope];
          if (
            !settings ||
            typeof settings !== 'object' ||
            Array.isArray(settings) ||
            (value !== undefined && typeof value !== 'boolean')
          ) {
            reject(new Error(`[react-native-weapp] wx.getSetting returned invalid ${scope} authorization settings`));
          } else resolve(value);
        },
        fail: reject,
      }),
    );
    const appValue = appField ? api.getAppAuthorizeSetting()?.[appField] : 'authorized';
    if (!['authorized', 'denied', 'not determined'].includes(appValue))
      throw mediaUnavailable(pkg, 'permissions', 'the WeChat APP authorization state is unavailable');
    const status =
      scopeValue === false || appValue === 'denied'
        ? 'denied'
        : scopeValue === true && appValue === 'authorized'
          ? 'granted'
          : 'undetermined';
    const permission: MediaPermission = {
      status,
      granted: status === 'granted',
      canAskAgain: status !== 'denied',
      expires: 'never',
    };
    return { permission, scopeValue };
  };
  const current = await read();
  if (!request || !current.permission.canAskAgain || current.scopeValue !== undefined) return current.permission;
  await new Promise<void>((resolve, reject) => api.authorize({ scope, success: () => resolve(), fail: reject }));
  const verified = await read();
  if (verified.scopeValue !== true)
    throw new Error(`[react-native-weapp] wx.authorize succeeded without granting ${scope}`);
  return verified.permission;
}

export function useMediaPermissions(
  getPermission: () => Promise<MediaPermission>,
  requestPermission: () => Promise<MediaPermission>,
  options: { get?: boolean; request?: boolean } = {},
) {
  const [permission, setPermission] = useState<MediaPermission | null>(null);
  const [error, setError] = useState<unknown>();
  const mounted = useRef(false);
  const get = useCallback(async () => {
    const value = await getPermission();
    if (mounted.current) setPermission(value);
    return value;
  }, [getPermission]);
  const request = useCallback(async () => {
    const value = await requestPermission();
    if (mounted.current) setPermission(value);
    return value;
  }, [requestPermission]);
  useEffect(() => {
    mounted.current = true;
    if (options.request || options.get !== false)
      (options.request ? request() : get()).catch((failure) => {
        if (mounted.current) setError(failure);
      });
    return () => {
      mounted.current = false;
    };
  }, [get, request, options.get, options.request]);
  if (error) throw error;
  return [permission, request, get] as const;
}
