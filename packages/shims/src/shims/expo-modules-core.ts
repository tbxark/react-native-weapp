import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, DeviceEventEmitter } from '@react-native-weapp/components';

export class CodedError extends Error {
  code: string;
  info?: unknown;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'CodedError';
    this.code = code;
  }
}

export class UnavailabilityError extends CodedError {
  constructor(moduleName: string, propertyName: string) {
    super('ERR_UNAVAILABLE', `The method or property ${moduleName}.${propertyName} is not available on weapp.`);
    this.name = 'UnavailabilityError';
  }
}

export class EventEmitter<TEvents extends Record<string, (...args: any[]) => void> = any> {
  private listeners = new Map<keyof TEvents | string, Set<Function>>();
  private nativeModule?: any;

  constructor(nativeModule?: any) {
    this.nativeModule = nativeModule;
  }

  addListener<K extends keyof TEvents | string>(eventName: K, listener: Function) {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set();
      this.listeners.set(eventName, set);
    }
    set.add(listener);
    if (this.nativeModule?.addListener && this.nativeModule !== this) {
      this.nativeModule.addListener(eventName, listener);
    }
    return {
      remove: () => {
        this.removeListener(eventName, listener);
      },
    };
  }

  removeListener(eventName: keyof TEvents | string, listener: Function) {
    this.listeners.get(eventName)?.delete(listener);
    if (this.nativeModule?.removeListener && this.nativeModule !== this) {
      this.nativeModule.removeListener(eventName, listener);
    }
  }

  removeAllListeners(eventName: keyof TEvents | string) {
    this.listeners.delete(eventName);
    this.nativeModule?.removeAllListeners?.(eventName);
  }

  emit(eventName: keyof TEvents | string, ...args: any[]) {
    for (const listener of [...(this.listeners.get(eventName) ?? [])]) {
      listener(...args);
    }
  }

  listenerCount(eventName: keyof TEvents | string) {
    return this.listeners.get(eventName)?.size ?? 0;
  }
}

export class NativeModule<
  TEvents extends Record<string, (...args: any[]) => void> = any,
> extends EventEmitter<TEvents> {
  removeListeners(_count: number) {}
}

export class SharedObject<
  TEvents extends Record<string, (...args: any[]) => void> = any,
> extends EventEmitter<TEvents> {
  release() {}
}

export class SharedRef<
  TData = unknown,
  TEvents extends Record<string, (...args: any[]) => void> = any,
> extends SharedObject<TEvents> {
  nativeRefType = 'unknown';
  declare _data?: TData;
}

const registeredModules = new Map<string, any>();

export function registerWebModule<T extends Record<string, any> | (new () => any)>(
  moduleImplementation: T,
  moduleName?: string,
) {
  const instance =
    typeof moduleImplementation === 'function' ? new (moduleImplementation as any)() : moduleImplementation;
  if (moduleName) registeredModules.set(moduleName, instance);
  return instance;
}

export function requireOptionalNativeModule<T = any>(moduleName: string): T | null {
  return (registeredModules.get(moduleName) as T | undefined) ?? null;
}

export function requireNativeModule<T = any>(moduleName: string): T {
  const found = requireOptionalNativeModule<T>(moduleName);
  if (found == null) throw new UnavailabilityError(moduleName, 'module');
  return found;
}

export function createPermissionHook<Permission = any, Options = any>({
  getMethod,
  requestMethod,
}: {
  getMethod: (options?: Options) => Promise<Permission>;
  requestMethod: (options?: Options) => Promise<Permission>;
}) {
  return function usePermissions(options?: { get?: boolean; request?: boolean } & Options) {
    const [status, setStatus] = useState<Permission | null>(null);
    const mounted = useRef(true);
    useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
      };
    }, []);
    const getPermission = useCallback(async () => {
      const next = await getMethod(options);
      if (mounted.current) setStatus(next);
      return next;
    }, []);
    const requestPermission = useCallback(async () => {
      const next = await requestMethod(options);
      if (mounted.current) setStatus(next);
      return next;
    }, []);
    useEffect(() => {
      if (options?.get !== false) void getPermission();
      if (options?.request) void requestPermission();
    }, []);
    return [status, requestPermission, getPermission] as const;
  };
}

export function useReleasingSharedObject<T extends { release?: () => void }>(
  factory: () => T,
  dependencies: unknown[],
): T {
  const ref = useRef<{ value: T; deps: unknown[] } | null>(null);
  const changed =
    !ref.current ||
    ref.current.deps.length !== dependencies.length ||
    dependencies.some((dep, index) => !Object.is(dep, ref.current!.deps[index]));
  if (changed) {
    ref.current?.value?.release?.();
    ref.current = { value: factory(), deps: [...dependencies] };
  }
  useEffect(() => {
    const current = ref.current?.value;
    return () => {
      current?.release?.();
    };
  }, dependencies);
  return ref.current!.value;
}

export const uuid = {
  v4() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
      const r = (Math.random() * 16) | 0;
      const v = char === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  },
};

export { Platform, DeviceEventEmitter };

export default {
  CodedError,
  UnavailabilityError,
  EventEmitter,
  NativeModule,
  SharedObject,
  SharedRef,
  Platform,
  DeviceEventEmitter,
  registerWebModule,
  requireOptionalNativeModule,
  requireNativeModule,
  createPermissionHook,
  useReleasingSharedObject,
  uuid,
};
