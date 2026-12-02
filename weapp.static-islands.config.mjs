const staticIslands = process.env.STATIC_ISLANDS !== 'false';
const metrics = process.env.RENDER_METRICS === 'true';

export default {
  projectName: `react-native-weapp-static-${staticIslands ? 'optimized' : 'baseline'}`,
  appid: process.env.WEAPP_APPID ?? 'touristappid',
  outDir: staticIslands ? 'dist-weapp-static-islands' : 'dist-weapp-static-baseline',
  pages: {
    'pages/index/index': './examples/StaticIslands.tsx',
    'pages/verify/index': './examples/Verify.tsx',
  },
  window: { navigationBarTitleText: '静态岛验证' },
  renderOptimization: { staticIslands, metrics },
  define: { __RNW_STATIC_PROBE_METRICS__: metrics },
};
