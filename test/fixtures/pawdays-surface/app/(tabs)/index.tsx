import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Asset } from 'expo-asset';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { useFonts } from 'expo-font';
import { GlassView } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import * as Linking from 'expo-linking';
import * as Localization from 'expo-localization';
import { router, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { Component, useEffect } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import PlatformDeep from 'react-native/Libraries/Utilities/Platform';
import { enableScreens, Screen } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import fontUrl from '../../assets/surface.ttf';
import { SurfaceIcon } from '../../icons/surface-icon';
import { surfaceAliasValue } from '@/fixture-lib';

enableScreens();
void SplashScreen.preventAutoHideAsync();

class MediaPermissionBoundary extends Component<any, { error: any }> {
  state = { error: null };
  static getDerivedStateFromError(error: any) {
    return { error };
  }
  render() {
    return this.state.error ? <Text testID="surface-media-error">{this.state.error.code}</Text> : this.props.children;
  }
}

function MediaPermissions() {
  const [permission] = ImagePicker.useMediaLibraryPermissions();
  return <Text testID="surface-media-permission">{permission?.status ?? 'not requested'}</Text>;
}

export default function SurfaceHome() {
  const [fontsLoaded] = useFonts({ SurfaceFont: fontUrl });
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();

  useEffect(() => {
    void AsyncStorage.setItem('surface-key', '1');
    void SecureStore.isAvailableAsync().then(
      (available) => available && SecureStore.setItemAsync('surface-secret', '1'),
    );
    void Haptics.selectionAsync();
    void SystemUI.setBackgroundColorAsync('#ffffff');
    void SplashScreen.hideAsync();
  }, []);

  const asset = Asset.fromModule(fontUrl);
  const cacheFile = new File(Paths.cache, 'surface.txt');
  const summary = [
    Constants.expoConfig?.name ?? 'missing-config',
    Localization.getLocales()[0]?.languageTag ?? 'missing-locale',
    PlatformDeep.OS,
    `font:${String(fontsLoaded)}`,
    `inset:${insets.top}`,
    `state:${AppState.currentState}`,
    `params:${JSON.stringify(params)}`,
    `asset:${asset.name}`,
    `cache:${cacheFile.uri.includes('cache')}`,
    `format:${SaveFormat.JPEG}`,
    `media:${ImagePicker.MediaTypeOptions.Images}`,
    `link:${Linking.createURL('/x')}`,
    `alias:${surfaceAliasValue}`,
  ].join('|');

  return (
    <Screen style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <LinearGradient testID="surface-gradient" colors={['#ffffff', '#99ccff']} style={{ padding: 8 }}>
        <GlassView>
          <Image
            testID="surface-image"
            source={{ uri: 'https://example.invalid/a.png' }}
            contentFit="contain"
            style={{ width: 20, height: 20 }}
          />
          <SurfaceIcon testID="surface-icon" color="#123456" size={24} />
          <DateTimePicker testID="surface-date" mode="date" value={new Date(2025, 4, 10)} />
          <Text testID="surface-summary">{summary}</Text>
          <MediaPermissionBoundary>
            <MediaPermissions />
          </MediaPermissionBoundary>
          <Pressable
            testID="push-object"
            onPress={() => router.push({ pathname: '/detail/[id]', params: { id: 'abc', from: 'home' } })}
          >
            <Text>push object</Text>
          </Pressable>
        </GlassView>
      </LinearGradient>
    </Screen>
  );
}
