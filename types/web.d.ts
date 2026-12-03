import type { ReactElement } from 'react';

export function renderToHTML(
  tree: unknown[],
  options?: { assetBase?: string; segments?: Map<number, unknown[]> },
): string;
export function mountDom(
  element: ReactElement,
  container: Element,
  options?: { document?: Document; assetBase?: string },
): { unmount(): void };
