import { Redirect } from 'expo-router';

export default function RedirectScreen() {
  return <Redirect href="/detail/abc?from=redirect" />;
}
