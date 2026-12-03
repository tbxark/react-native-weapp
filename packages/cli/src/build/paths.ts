import { createRequire } from 'node:module';
import { dirname } from 'node:path';

const require = createRequire(import.meta.url);
export const components = require.resolve('@react-native-weapp/components');
export const wxRuntime = require.resolve('@react-native-weapp/components/wx');
export const pageRuntime = require.resolve('@react-native-weapp/runtime/runtime/page');
export const webRuntime = require.resolve('@react-native-weapp/web/web/web-runtime');
export const segmentRuntime = require.resolve('@react-native-weapp/runtime/runtime/segments');
export const rnInternals = require.resolve('@react-native-weapp/components/apis/rn-internals');
export const routerPageRuntime = require.resolve('@react-native-weapp/runtime/router/page');
export const routerRuntime = require.resolve('@react-native-weapp/runtime/router/router');
export const staticIslandsRuntime = require.resolve('@react-native-weapp/runtime/runtime/static-islands');
export const packageRoots = ['host-spec', 'runtime', 'components', 'shims', 'cli', 'web'].map((name) =>
  dirname(require.resolve(`@react-native-weapp/${name}/package.json`)),
);
