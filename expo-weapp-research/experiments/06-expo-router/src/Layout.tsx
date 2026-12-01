import { createContext, useContext, useState, type ReactNode } from 'react';

const LayoutContext = createContext<{ visits: number; increment(): void } | null>(null);

export function Layout({ children }: { children: ReactNode }) {
  const [visits, setVisits] = useState(0);
  return (
    <LayoutContext.Provider value={{ visits, increment: () => setVisits((value) => value + 1) }}>
      {children}
    </LayoutContext.Provider>
  );
}

export function useLayout() {
  const layout = useContext(LayoutContext);
  if (!layout) throw new Error('Layout provider missing');
  return layout;
}
