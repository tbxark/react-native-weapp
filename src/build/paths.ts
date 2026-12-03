import { fileURLToPath } from 'node:url';

export const components = fileURLToPath(new URL('../index.js', import.meta.url));
export const pageRuntime = fileURLToPath(new URL('../page.js', import.meta.url));
export const webRuntime = fileURLToPath(new URL('../web-runtime.js', import.meta.url));
export const segmentRuntime = fileURLToPath(new URL('../segments.js', import.meta.url));
export const rnInternals = fileURLToPath(new URL('../rn-internals.js', import.meta.url));
export const routerPageRuntime = fileURLToPath(new URL('../router/page.js', import.meta.url));
export const routerRuntime = fileURLToPath(new URL('../router/router.js', import.meta.url));
export const staticIslandsRuntime = fileURLToPath(new URL('../static-islands.js', import.meta.url));
