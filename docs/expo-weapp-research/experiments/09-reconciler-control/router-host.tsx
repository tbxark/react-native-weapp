import { createContext, useContext } from 'react';
import type { ComponentType } from 'react';
import { createReactPage } from './register-page';

const ParamsContext = createContext<Record<string, string>>({});

export function useRouter() {
  return { params: useContext(ParamsContext) };
}

export function createRoutedPage(Screen: ComponentType) {
  return createReactPage((params) => (
    <ParamsContext.Provider value={params}><Screen /></ParamsContext.Provider>
  ));
}
