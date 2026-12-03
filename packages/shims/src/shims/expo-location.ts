import { useCallback, useEffect, useRef, useState } from 'react';

export const Accuracy = { Lowest: 1, Low: 2, Balanced: 3, High: 4, Highest: 5, BestForNavigation: 6 } as const;
export const ActivityType = { Other: 1, AutomotiveNavigation: 2, Fitness: 3, OtherNavigation: 4, Airborne: 5 } as const;
export const GeofencingEventType = { Enter: 1, Exit: 2 } as const;
export const GeofencingRegionState = { Unknown: 0, Inside: 1, Outside: 2 } as const;
export const PermissionStatus = { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' } as const;

type LocationOptions = {
  accuracy?: number;
  timeInterval?: number;
  distanceInterval?: number;
  mayShowUserSettingsDialog?: boolean;
};
type LocationObject = {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    speed: number | null;
    altitude: null;
    altitudeAccuracy: null;
    heading: null;
  };
  timestamp: number;
};
type PermissionResponse = {
  status: 'granted' | 'denied' | 'undetermined';
  granted: boolean;
  canAskAgain: boolean;
  expires: 'never';
};
type Watcher = {
  active: boolean;
  accuracy: number;
  callback(location: LocationObject): void;
  report(error: any): void;
  remove(): void;
};
type Session = {
  pending: Promise<void>;
  started: boolean;
  reading: boolean;
  watchers: Set<Watcher>;
  listener(): void;
  onError(error: any): void;
};
const sessions = new WeakMap<object, Session>();

function unavailable(method: string, reason: string) {
  const error = new Error(`[react-native-weapp] expo-location.${method} is unavailable: ${reason}`);
  (error as any).code = 'ERR_LOCATION_UNAVAILABLE';
  return error;
}

function nativeApi(...methods: string[]): any {
  if (typeof __RN_WEAPP_WEB__ !== 'undefined' && __RN_WEAPP_WEB__)
    throw unavailable(methods[0], 'Web preview does not access device location');
  const api = typeof wx === 'undefined' ? undefined : wx;
  for (const method of methods)
    if (typeof api?.[method] !== 'function') throw unavailable(method, `wx.${method} is not supported`);
  return api;
}

function validateOptions(options: LocationOptions) {
  if (
    options.accuracy !== undefined &&
    (!Number.isInteger(options.accuracy) || options.accuracy < 1 || options.accuracy > 6)
  )
    throw new TypeError('expo-location accuracy must be an Accuracy value');
  if (
    (options.timeInterval !== undefined && options.timeInterval !== 0) ||
    (options.distanceInterval !== undefined && options.distanceInterval !== 0)
  )
    throw unavailable('location options', 'native time and distance intervals are not supported');
  if (options.mayShowUserSettingsDialog)
    throw unavailable('location options', 'the Android settings dialog is not supported');
}

function position(api: any, options: LocationOptions): Promise<LocationObject> {
  return new Promise((resolve, reject) =>
    api.getLocation({
      type: 'wgs84',
      isHighAccuracy: (options.accuracy ?? Accuracy.Balanced) >= Accuracy.High,
      success(result: any) {
        if (
          !Number.isFinite(result?.latitude) ||
          Math.abs(result.latitude) > 90 ||
          !Number.isFinite(result?.longitude) ||
          Math.abs(result.longitude) > 180
        ) {
          reject(new Error('[react-native-weapp] wx.getLocation returned invalid coordinates'));
          return;
        }
        const nonnegative = (value: any) =>
          typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
        resolve({
          coords: {
            latitude: result.latitude,
            longitude: result.longitude,
            accuracy: nonnegative(result.horizontalAccuracy) ?? nonnegative(result.accuracy),
            speed: nonnegative(result.speed),
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
          },
          timestamp: Date.now(),
        });
      },
      fail: reject,
    }),
  );
}

export async function getCurrentPositionAsync(options: LocationOptions = {}): Promise<LocationObject> {
  validateOptions(options);
  return position(nativeApi('getLocation'), options);
}

export async function getForegroundPermissionsAsync(): Promise<PermissionResponse> {
  const api = nativeApi('getSetting');
  return new Promise((resolve, reject) =>
    api.getSetting({
      success(result: any) {
        const setting = result?.authSetting;
        const value = setting?.['scope.userLocation'];
        if (
          !setting ||
          typeof setting !== 'object' ||
          Array.isArray(setting) ||
          (value !== undefined && typeof value !== 'boolean')
        ) {
          reject(new Error('[react-native-weapp] wx.getSetting returned invalid authorization settings'));
          return;
        }
        const status = value === true ? 'granted' : value === false ? 'denied' : 'undetermined';
        resolve({ status, granted: status === 'granted', canAskAgain: status !== 'denied', expires: 'never' });
      },
      fail: reject,
    }),
  );
}

export async function requestForegroundPermissionsAsync(): Promise<PermissionResponse> {
  const api = nativeApi('getSetting', 'authorize');
  const current = await getForegroundPermissionsAsync();
  if (current.status !== 'undetermined') return current;
  await new Promise<void>((resolve, reject) =>
    api.authorize({ scope: 'scope.userLocation', success: () => resolve(), fail: reject }),
  );
  const permission = await getForegroundPermissionsAsync();
  if (!permission.granted)
    throw new Error('[react-native-weapp] wx.authorize succeeded without granting location permission');
  return permission;
}

export function useForegroundPermissions(options: { get?: boolean; request?: boolean } = {}) {
  const [permission, setPermission] = useState<PermissionResponse | null>(null);
  const [error, setError] = useState<unknown>();
  const mounted = useRef(false);
  const get = useCallback(async () => {
    const result = await getForegroundPermissionsAsync();
    if (mounted.current) setPermission(result);
    return result;
  }, []);
  const request = useCallback(async () => {
    const result = await requestForegroundPermissionsAsync();
    if (mounted.current) setPermission(result);
    return result;
  }, []);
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

function enqueue(session: Session, operation: () => Promise<void>) {
  const pending = session.pending.then(operation);
  session.pending = pending.catch(() => {});
  return pending;
}

export async function watchPositionAsync(
  options: LocationOptions,
  callback: (location: LocationObject) => void,
  errorHandler?: (reason: string) => void,
): Promise<{ remove(): void }> {
  validateOptions(options);
  if (typeof callback !== 'function' || (errorHandler !== undefined && typeof errorHandler !== 'function'))
    throw new TypeError('expo-location requires a location callback and an optional error callback');
  const api = nativeApi(
    'getLocation',
    'startLocationUpdate',
    'stopLocationUpdate',
    'onLocationChange',
    'offLocationChange',
    'onLocationChangeError',
    'offLocationChangeError',
  );
  let session = sessions.get(api);
  if (!session) {
    const state: Session = {
      pending: Promise.resolve(),
      started: false,
      reading: false,
      watchers: new Set(),
      listener() {
        if (!state.watchers.size || state.reading) return;
        state.reading = true;
        const targets = [...state.watchers];
        const accuracy = Math.max(...targets.map((watcher) => watcher.accuracy));
        // Callback coordinates are documented as GCJ02; acquire an explicit WGS84 fix instead.
        position(api, { accuracy })
          .then(
            (location) => {
              for (const watcher of targets) if (watcher.active) watcher.callback(location);
            },
            (error) => {
              for (const watcher of targets) if (watcher.active) watcher.report(error);
            },
          )
          .finally(() => {
            state.reading = false;
          });
      },
      onError(error) {
        for (const watcher of [...state.watchers]) if (watcher.active) watcher.report(error);
      },
    };
    session = state;
    sessions.set(api, state);
  }
  const state = session;
  const watcher: Watcher = {
    active: true,
    accuracy: options.accuracy ?? Accuracy.Balanced,
    callback,
    report(error) {
      const reason = error?.errMsg ?? error?.message ?? String(error);
      if (errorHandler) errorHandler(reason);
      else console.warn(`[react-native-weapp] expo-location watcher failed: ${reason}`);
    },
    remove() {
      if (!watcher.active) return;
      watcher.active = false;
      state.watchers.delete(watcher);
      void enqueue(state, async () => {
        if (!state.watchers.size && state.started) {
          await new Promise<void>((resolve, reject) =>
            api.stopLocationUpdate({ success: () => resolve(), fail: reject }),
          );
          state.started = false;
          api.offLocationChange(state.listener);
          api.offLocationChangeError(state.onError);
        }
      }).catch(watcher.report);
    },
  };
  await enqueue(state, async () => {
    state.watchers.add(watcher);
    if (state.started) return;
    try {
      api.onLocationChange(state.listener);
      api.onLocationChangeError(state.onError);
      await new Promise<void>((resolve, reject) =>
        api.startLocationUpdate({ type: 'wgs84', success: () => resolve(), fail: reject }),
      );
      state.started = true;
    } catch (error) {
      watcher.active = false;
      state.watchers.delete(watcher);
      api.offLocationChange(state.listener);
      api.offLocationChangeError(state.onError);
      throw error;
    }
  });
  return watcher;
}

export async function hasServicesEnabledAsync(): Promise<boolean> {
  const enabled = nativeApi('getSystemSetting').getSystemSetting()?.locationEnabled;
  if (typeof enabled !== 'boolean')
    throw unavailable('hasServicesEnabledAsync', 'the system location service state is unavailable');
  return enabled;
}

export async function getLastKnownPositionAsync(options?: any): Promise<never> {
  throw unavailable('getLastKnownPositionAsync', 'last-known native fixes are not supported');
}
export async function getBackgroundPermissionsAsync(): Promise<never> {
  throw unavailable('getBackgroundPermissionsAsync', 'Expo background location is not supported');
}
export async function requestBackgroundPermissionsAsync(): Promise<never> {
  throw unavailable('requestBackgroundPermissionsAsync', 'Expo background location is not supported');
}
export function useBackgroundPermissions(options?: any): never {
  throw unavailable('useBackgroundPermissions', 'Expo background location is not supported');
}
export async function startLocationUpdatesAsync(taskName: string, options?: any): Promise<never> {
  throw unavailable('startLocationUpdatesAsync', 'Expo TaskManager background tasks are not supported');
}
export async function stopLocationUpdatesAsync(taskName: string): Promise<never> {
  throw unavailable('stopLocationUpdatesAsync', 'Expo TaskManager background tasks are not supported');
}
export async function hasStartedLocationUpdatesAsync(taskName: string): Promise<never> {
  throw unavailable('hasStartedLocationUpdatesAsync', 'Expo TaskManager background tasks are not supported');
}
export async function isBackgroundLocationAvailableAsync(): Promise<boolean> {
  return false;
}
export async function geocodeAsync(address: string, options?: any): Promise<never> {
  throw unavailable('geocodeAsync', 'geocoding is not supported');
}
export async function reverseGeocodeAsync(location: any, options?: any): Promise<never> {
  throw unavailable('reverseGeocodeAsync', 'reverse geocoding is not supported');
}
export async function getHeadingAsync(): Promise<never> {
  throw unavailable('getHeadingAsync', 'calibrated heading is not supported');
}
export async function watchHeadingAsync(callback: any, errorHandler?: any): Promise<never> {
  throw unavailable('watchHeadingAsync', 'calibrated heading is not supported');
}
export async function getProviderStatusAsync(): Promise<never> {
  throw unavailable('getProviderStatusAsync', 'native provider details are not supported');
}
export async function enableNetworkProviderAsync(): Promise<never> {
  throw unavailable('enableNetworkProviderAsync', 'the Android settings dialog is not supported');
}
export async function startGeofencingAsync(taskName: string, regions: any[]): Promise<never> {
  throw unavailable('startGeofencingAsync', 'Expo TaskManager geofencing is not supported');
}
export async function stopGeofencingAsync(taskName: string): Promise<never> {
  throw unavailable('stopGeofencingAsync', 'Expo TaskManager geofencing is not supported');
}
export async function hasStartedGeofencingAsync(taskName: string): Promise<never> {
  throw unavailable('hasStartedGeofencingAsync', 'Expo TaskManager geofencing is not supported');
}

export default {
  Accuracy,
  ActivityType,
  GeofencingEventType,
  GeofencingRegionState,
  PermissionStatus,
  getCurrentPositionAsync,
  watchPositionAsync,
  getForegroundPermissionsAsync,
  requestForegroundPermissionsAsync,
  useForegroundPermissions,
  hasServicesEnabledAsync,
  getLastKnownPositionAsync,
  getBackgroundPermissionsAsync,
  requestBackgroundPermissionsAsync,
  useBackgroundPermissions,
  startLocationUpdatesAsync,
  stopLocationUpdatesAsync,
  hasStartedLocationUpdatesAsync,
  isBackgroundLocationAvailableAsync,
  geocodeAsync,
  reverseGeocodeAsync,
  getHeadingAsync,
  watchHeadingAsync,
  getProviderStatusAsync,
  enableNetworkProviderAsync,
  startGeofencingAsync,
  stopGeofencingAsync,
  hasStartedGeofencingAsync,
};
