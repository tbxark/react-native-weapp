import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ProductHref } from './router-native';

const RouteContext = createContext<{
  id: string | undefined;
  setId(id: string | undefined): void;
} | null>(null);

export function RouteProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useState<string>();
  return <RouteContext.Provider value={{ id, setId }}>{children}</RouteContext.Provider>;
}

export function useRoute() {
  const route = useContext(RouteContext);
  if (!route) throw new Error('Route provider missing');
  return route;
}

export function useRouter() {
  const { setId } = useRoute();
  return {
    push({ params }: ProductHref) { setId(params.id); },
    back() { setId(undefined); },
  };
}

export function useLocalSearchParams<T>() {
  const { id } = useRoute();
  return { id } as T;
}
