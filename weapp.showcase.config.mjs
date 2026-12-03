export default {
  projectName: 'react-native-weapp-showcase',
  appid: process.env.WEAPP_APPID ?? 'touristappid',
  outDir: 'dist-weapp-showcase',
  router: { appDir: './examples/showcase/routes', initialRoute: '/' },
  requiredPrivateInfos: ['getLocation', 'onLocationChange', 'startLocationUpdate'],
  permission: { 'scope.userLocation': { desc: '用于演示单次定位与持续定位' } },
  window: { navigationStyle: 'custom', navigationBarTitleText: '组件功能检查', backgroundColor: '#f3f6fa' },
  web: { outDir: 'dist-web-showcase', title: '组件功能检查' },
};
