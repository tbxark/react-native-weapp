const path = require('node:path');
const { NormalModuleReplacementPlugin } = require('webpack');

const experiment = process.env.WEAPP_EXPERIMENT || 'adapter';
const rn = path.resolve(__dirname, '../src/react-native-weapp.tsx');
const rnw = ['rnw', 'rnw-patch', 'benchmark-rnw'].includes(experiment);

module.exports = {
  projectName: 'expo-weapp-poc',
  designWidth: 750,
  sourceRoot: 'src',
  outputRoot: process.env.WEAPP_OUTPUT || 'dist',
  framework: 'react',
  compiler: 'webpack5',
  cache: { enable: false },
  mini: {
    webpackChain(chain) {
      chain.resolve.extensions.prepend('.weapp.ts').prepend('.weapp.tsx');
      if (experiment !== 'baseline') {
        const adapter = experiment === 'benchmark-baseline'
          ? path.resolve(__dirname, '../src/proof/taro-components.tsx')
          : rn;
        chain.resolve.alias.set(
          'react-native$',
          rnw ? require.resolve('react-native-web/dist/index.js') : adapter,
        );
      }
      if (experiment === 'expo-module') {
        for (const module of ['expo-clipboard', 'expo-location']) {
          chain.resolve.alias.set(`${module}$`, path.resolve(__dirname, `../src/proof/${module}.ts`));
        }
      }
      if (experiment === 'rnw-patch') {
        const source = path.dirname(require.resolve('react-native-web/dist/exports/createElement/index.js'));
        const replacement = path.resolve(__dirname, '../src/proof/create-element.ts');
        chain.plugin('rnw-create-element').use(NormalModuleReplacementPlugin, [
          /createElement(?:[/\\]index(?:\.js)?)?$/,
          (request) => {
            const target = path.resolve(request.context, request.request);
            if (target === source || target === path.join(source, 'index.js') || target === path.join(source, 'index')) {
              request.request = replacement;
            }
          },
        ]);
      }
      if (experiment.startsWith('router-')) {
        chain.resolve.alias.set(
          'expo-router$',
          path.resolve(__dirname, `../src/proof/${experiment}.tsx`),
        );
      }
    },
  },
};
