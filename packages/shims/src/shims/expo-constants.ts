const wxAvailable = typeof wx !== 'undefined';
const expoConfig = typeof __RN_WEAPP_EXPO_CONFIG__ === 'undefined' ? {} : __RN_WEAPP_EXPO_CONFIG__;

const constants = {
  expoConfig,
  expoVersion: null,
  manifest: null,
  manifest2: null,
  appOwnership: null,
  executionEnvironment: 'standalone',
  platform: { weapp: {} },
  deviceName: 'WeChat',
  isDevice: true,
  sessionId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
  statusBarHeight: (wxAvailable && wx.getWindowInfo?.().statusBarHeight) || 0,
  systemFonts: [],
  debugMode: false,
  nativeAppVersion: expoConfig.version ?? null,
  nativeBuildVersion: null,
  linkingUri: '',
  getWebViewUserAgentAsync() {
    return Promise.resolve(null);
  },
};
export const Constants = constants;
export const ExecutionEnvironment = { Bare: 'bare', Standalone: 'standalone', StoreClient: 'storeClient' };
export const AppOwnership = { Standalone: 'standalone', Expo: 'expo', Guest: 'guest' };
export const UserInterfaceIdiom = { Handset: 'handset', Tablet: 'tablet', TV: 'tv', Unsupported: 'unsupported' };
export default constants;
