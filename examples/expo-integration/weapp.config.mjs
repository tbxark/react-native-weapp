export default {
  projectName: 'expo-integration-example',
  appid: process.env.WEAPP_APPID ?? 'touristappid',
  outDir: 'dist-weapp',
  router: { appDir: './app', initialRoute: '/' },
  window: { navigationBarTitleText: 'Expo Integration' },
  web: { outDir: 'dist-web', title: 'Expo Integration (weapp preview)' },
};
