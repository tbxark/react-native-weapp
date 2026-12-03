import { useLocalSearchParams } from 'expo-router';
import { ShowcaseCase } from '../../Showcase';

export default function CasePage() {
  const params = useLocalSearchParams();
  return <ShowcaseCase caseId={String(params.id ?? '')} />;
}
