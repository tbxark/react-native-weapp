export function createPermissionHook() {
  throw Object.assign(new Error('Corpus adapter: expo-modules-core permission hooks are not implemented'), {
    code: 'RNW_CORPUS_ADAPTER_UNAVAILABLE',
  });
}
