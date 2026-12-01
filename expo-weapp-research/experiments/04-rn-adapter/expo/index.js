import { registerRootComponent } from 'expo';
import Counter from './src/Counter';

const App = process.env.EXPO_PUBLIC_DEMO === 'layout'
  ? require('./src/LayoutLab').default
  : Counter;
registerRootComponent(App);
