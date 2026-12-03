import { CameraMode, CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { Button, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import AntDesign from '@expo/vector-icons/AntDesign';
import Feather from '@expo/vector-icons/Feather';
import FontAwesome6 from '@expo/vector-icons/FontAwesome6';

const styles = StyleSheet.create({ container: { padding: 20, gap: 12 }, preview: { width: 100, height: 100 } });
export default function App() {
  const camera = useRef<CameraView>(null);
  const [permission, request, get] = useCameraPermissions({ get: false });
  const [result, setResult] = useState('idle');
  const [count, setCount] = useState(0);
  const mode: CameraMode = 'picture';
  const facing: CameraType = 'back';
  const perform = async (operation) => {
    setResult('pending');
    try {
      setResult(JSON.stringify(await operation()) ?? 'done');
    } catch (error) {
      setResult(error.code ?? error.message);
    }
  };
  return (
    <View style={styles.container}>
      <Text testID="sample">Expo Camera Example import surface</Text>
      <Text testID="metadata">{`${mode}|${facing}|${typeof CameraView}|${[AntDesign, Feather, FontAwesome6].map((icon) => typeof icon).join('|')}`}</Text>
      <Text testID="result">{result}</Text>
      <Text testID="permission">{permission?.status ?? 'unknown'}</Text>
      <Image
        source={{ uri: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }}
        style={styles.preview}
      />
      <Button testID="get" title="Read camera permission" onPress={() => perform(get)} />
      <Button testID="request" title="Request camera permission" onPress={() => perform(request)} />
      <Button
        testID="probe"
        title="Probe camera availability"
        onPress={() => perform(() => CameraView.isAvailableAsync())}
      />
      <Button
        testID="icons"
        title="Try unsupported icon adapter"
        onPress={() => perform(() => AntDesign({ name: 'camera' }))}
      />
      <Pressable testID="counter" onPress={() => setCount(count + 1)}>
        <Text testID="count">{count}</Text>
      </Pressable>
      <Text testID="camera-mounted">{String(camera.current !== null)}</Text>
    </View>
  );
}
