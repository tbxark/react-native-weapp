import { useEffect, useRef, useState } from 'react';

export function useEvent(emitter: any, eventName: string, initialState: any = null) {
  const [event, setEvent] = useState(initialState);
  useEffect(() => {
    const subscription = emitter.addListener(eventName, setEvent);
    return () => subscription.remove();
  }, [emitter, eventName]);
  return event;
}
export function useEventListener(emitter: any, eventName: string, listener: (event: any) => void) {
  const current = useRef(listener);
  current.current = listener;
  useEffect(() => {
    const subscription = emitter.addListener(eventName, (event: any) => current.current(event));
    return () => subscription.remove();
  }, [emitter, eventName]);
}
export function registerRootComponent() {}
export function isRunningInExpoGo() {
  return false;
}
export function reloadAppAsync() {
  return Promise.resolve();
}
export default {};
