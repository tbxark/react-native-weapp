import DetailScreen from './DetailScreen';
import HomeScreen from './HomeScreen';
import { Layout } from './Layout';
import { RouteProvider, useRoute } from './router-single';

function Screen() {
  const route = useRoute();
  return route.id === undefined ? <HomeScreen /> : <DetailScreen />;
}

export default function Single() {
  return <RouteProvider><Layout><Screen /></Layout></RouteProvider>;
}
