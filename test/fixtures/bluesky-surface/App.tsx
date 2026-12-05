import { useState } from 'react';
import { Button, Text, View } from 'react-native';
import { debugSurface } from './debug.js';
import { deviceSurface } from './device.js';
import { notificationSurface } from './notifications.js';
import { cameraOptions, pickerSurface } from './picker.js';
import { mediaSurface } from './manip.js';
import { linkSurface } from './link.js';
import { Album, Asset, requestPermissionsAsync, usePermissions } from './media-library.js';

export default function App() {
  const [result, setResult] = useState('idle');
  const [count, setCount] = useState(0);
  const [, request] = usePermissions({ get: false });
  const perform = async (operation) => {
    setResult('pending');
    try {
      setResult(JSON.stringify(await operation()) ?? 'done');
    } catch (error) {
      setResult(error.code ?? error.message);
    }
  };
  const operations = {
    copy: () => debugSurface.Clipboard.setStringAsync('surface-test'),
    paste: () => debugSurface.Clipboard.getStringAsync(),
    location: () => deviceSurface.Location.getForegroundPermissionsAsync(),
    geocode: () => deviceSurface.Location.reverseGeocodeAsync({ latitude: 0, longitude: 0 }),
    permissionHook: () =>
      typeof deviceSurface.createPermissionHook({ getMethod: async () => ({}), requestMethod: async () => ({}) }),
    picker: () => pickerSurface.launchCameraAsync(cameraOptions),
    notifications: () => notificationSurface.Notifications.requestPermissionsAsync(),
    badgeGet: () => notificationSurface.getBadgeCountAsync(),
    badgeSet: () => notificationSurface.setBadgeCountAsync(1),
    available: () => mediaSurface.Sharing.isAvailableAsync(),
    sharing: () => mediaSurface.Sharing.shareAsync('wxfile://tmp/image.png'),
    browser: () => linkSurface.WebBrowser.openBrowserAsync('https://example.invalid'),
    asset: () => Asset.create('wxfile://tmp/image.png'),
    album: () => Album.create('test'),
    mediaPermission: () => requestPermissionsAsync(),
    mediaHook: () => request(),
  };
  return (
    <View style={{ padding: 20, gap: 12 }}>
      <Text testID="sample">Bluesky import surface</Text>
      <Text testID="metadata">
        {[
          deviceSurface.Platform.OS,
          notificationSurface.Platform.OS,
          mediaSurface.SaveFormat.PNG,
          mediaSurface.EncodingType.UTF8,
          typeof mediaSurface.Directory,
          typeof mediaSurface.File,
          typeof mediaSurface.Paths,
          typeof mediaSurface.RNImage,
          typeof debugSurface.TouchableWithoutFeedback,
          typeof debugSurface.View,
          typeof linkSurface.Linking,
          typeof Album,
          typeof Asset,
        ].join('|')}
      </Text>
      <Text testID="result">{result}</Text>
      <Text testID="count">{count}</Text>
      {Object.entries(operations).map(([name, operation]) => (
        <Button key={name} testID={name} title={name} onPress={() => perform(operation)} />
      ))}
      <Button testID="counter" title="counter" onPress={() => setCount(count + 1)} />
    </View>
  );
}
