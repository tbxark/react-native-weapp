export default {
  projectName: 'react-native-weapp-showcase',
  appid: process.env.WEAPP_APPID ?? 'touristappid',
  outDir: 'dist-weapp-showcase',
  router: { appDir: './examples/showcase/routes', initialRoute: '/' },
  window: { navigationStyle: 'custom', navigationBarTitleText: '组件功能检查', backgroundColor: '#f3f6fa' },
  web: { outDir: 'dist-web-showcase', title: '组件功能检查' },
};
