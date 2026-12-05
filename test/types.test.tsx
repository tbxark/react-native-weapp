import { createRef } from 'react';
import {
  Animated,
  FlatList,
  Image,
  Linking,
  ScrollView,
  Text,
  TextInput,
  View,
  type ListHandle,
  type ScrollViewHandle,
  type WeappBuildConfig,
} from 'react-native-weapp';
import { mountDom } from 'react-native-weapp/web';
import { defineConfig } from 'react-native-weapp/config';
import {
  WeappButton,
  WeappNative,
  login,
  checkSession,
  useShareMessage,
  useShareTimeline,
  requestSubscribeMessage,
  requestPayment,
  getLaunchOptionsSync,
  getUpdateManager,
  LaunchScene,
  createSharedContext,
  SubNavigator,
  useSubNavigation,
  useSubRoute,
  type WeappOpenType,
} from 'react-native-weapp/wx';

const locationConfig: WeappBuildConfig = defineConfig({
  pages: { 'pages/index/index': './App.tsx' },
  reactCompiler: true,
  initialRenderingCache: 'dynamic',
  requiredPrivateInfos: ['getLocation'],
  permission: { 'scope.userLocation': { desc: '用于显示附近门店' } },
  renderOptimization: { metrics: true, keyedChildren: true, suspendHiddenUpdates: true },
  experimental: { componentFramework: 'glass-easel', renderer: 'webview' },
});
void locationConfig;
// @ts-expect-error initialRenderingCache only accepts static or dynamic.
void defineConfig({ initialRenderingCache: 'always' });
// @ts-expect-error defineConfig checks WeappBuildConfig keys strictly.
void defineConfig({ reactCompiler: 'true' });
// @ts-expect-error experimental.renderer only accepts webview or skyline.
void defineConfig({ experimental: { renderer: 'canvas' } });
// @ts-expect-error Permission descriptions must be strings.
const invalidPermissionConfig: WeappBuildConfig = { permission: { 'scope.userLocation': { desc: 42 } } };
void invalidPermissionConfig;
// @ts-expect-error React Compiler only accepts a boolean switch.
const invalidCompilerConfig: WeappBuildConfig = { reactCompiler: 'true' };
void invalidCompilerConfig;

<View keyedChildren />;
<ScrollView keyedChildren contentContainerStyle={{ padding: 4 }} />;

const phoneOpenType: WeappOpenType = 'getPhoneNumber|agreePrivacyAuthorization';
<WeappButton
  openType={phoneOpenType}
  style={{ padding: 8 }}
  onPress={({ nativeEvent }) => nativeEvent.pageX?.toFixed(1)}
  onGetPhoneNumber={({ nativeEvent }) => nativeEvent.code?.toUpperCase()}
/>;
<WeappButton
  openType="getRealtimePhoneNumber|agreePrivacyAuthorization"
  phoneNumberNoQuotaToast={false}
  onGetRealtimePhoneNumber={({ nativeEvent }) => nativeEvent.code?.toUpperCase()}
  onAgreePrivacyAuthorization={({ nativeEvent }) => void nativeEvent}
/>;
<WeappButton openType="agreePrivacyAuthorization" />;
<WeappButton openType="chooseAvatar" onChooseAvatar={({ nativeEvent }) => nativeEvent.avatarUrl.toUpperCase()} />;
<TextInput
  inputMode="nickname"
  selectionColor="#111"
  selection={{ start: 0, end: 2 }}
  holdKeyboard
  alwaysEmbed
  onNicknameReview={({ nativeEvent }) => Boolean(nativeEvent.pass)}
/>;
<Image src="/a.webp" resizeMode="widthFix" webp showMenuByLongpress fadeIn />;
<ScrollView
  scrollIntoView="anchor"
  scrollAnchoring
  enableBackToTop
  onScrollBeginDrag={() => {}}
  onScrollEndDrag={() => {}}
/>;
<WeappNative
  type="map"
  attributes={{
    longitude: 116.3,
    latitude: 39.9,
    markers: [{ id: 1, latitude: 39.9, longitude: 116.3, iconPath: '/marker.png' }],
  }}
  events={{
    markertap: ({ nativeEvent }) => nativeEvent.markerId.toFixed(),
    regionchange: (event) => event.causedBy?.toUpperCase(),
  }}
/>;
<WeappNative
  type="video"
  attributes={{
    id: 'player',
    src: '/clip.mp4',
    'object-fit': 'contain',
    direction: 90,
    'picture-in-picture-mode': ['push', 'pop'],
  }}
  events={{
    timeupdate: (event) => event.nativeEvent.currentTime.toFixed(),
    progress: (event) => event.nativeEvent.buffered.toFixed(),
  }}
/>;
<WeappNative
  type="web-view"
  attributes={{ src: 'https://example.invalid/' }}
  events={{ message: (event) => event.nativeEvent.data.map(String) }}
/>;
// @ts-expect-error A map requires both coordinates.
<WeappNative type="map" attributes={{ longitude: 116.3 }} />;
// @ts-expect-error Web views do not expose map events.
<WeappNative type="web-view" events={{ markertap: () => {} }} />;
// @ts-expect-error Unknown native attributes are not transported.
<WeappNative type="video" attributes={{ arbitrary: true }} />;
// @ts-expect-error Native hosts are leaves.
<WeappNative type="video">unsupported child</WeappNative>;
// @ts-expect-error Arbitrary runtime tags are not supported by WXML.
<WeappNative type="canvas" />;
const loginCode: Promise<string> = login({ timeout: 5000 });
const checkedSession: Promise<void> = checkSession();
void loginCode;
void checkedSession;
const shareConfig: WeappBuildConfig = { share: { message: true, timeline: true } };
void shareConfig;
useShareMessage((event) => ({
  title: event.from,
  path: '/pages/index/index',
  promise: Promise.resolve({ title: 'later' }),
}));
useShareTimeline({ title: 'timeline', query: 'item=1', promise: Promise.resolve({ query: 'item=2' }) });
const subscription: Promise<{ errMsg: string; [templateId: string]: string }> = requestSubscribeMessage({
  tmplIds: ['template'],
});
const payment: Promise<{ errMsg: string }> = requestPayment({
  timeStamp: '1',
  nonceStr: 'fixture',
  package: 'prepay_id=fixture',
  paySign: 'fixture',
  signType: 'RSA',
});
void subscription;
void payment;
const launchScene: number = getLaunchOptionsSync().scene;
const chatScene: 1007 = LaunchScene.CHAT;
void launchScene;
void chatScene;
const update = getUpdateManager();
update.onCheckForUpdate(({ hasUpdate }) => hasUpdate.valueOf()).remove();
update.onUpdateReady(() => {}).remove();
update.onUpdateFailed(() => {}).remove();
// @ts-expect-error Native update unsubscription is not documented.
update.offUpdateReady(() => {});
// @ts-expect-error Timeline shares cannot change the page path.
useShareTimeline({ path: '/pages/other/index' });
// @ts-expect-error Share callback returns a descriptor, not a bare promise.
useShareMessage(async () => ({ title: 'invalid' }));
requestPayment({
  timeStamp: '1',
  nonceStr: 'fixture',
  package: 'prepay_id=fixture',
  paySign: 'fixture',
  // @ts-expect-error Native signing algorithms are explicit, not arbitrary.
  signType: 'SHA256',
});
// @ts-expect-error wx.login is an API, not a button open type.
<WeappButton openType="login" />;
// @ts-expect-error Privacy combinations are not arbitrary.
<WeappButton openType="chooseAvatar|agreePrivacyAuthorization" />;
// @ts-expect-error checkSession has no documented timeout parameter.
checkSession({ timeout: 5000 });

const listRef = createRef<ListHandle>();
const scrollRef = createRef<ScrollViewHandle>();
const rows = [{ title: 'First' }];
const list = <FlatList ref={listRef} data={rows} renderItem={({ item }) => <Text>{item.title}</Text>} />;
const scrollView = <ScrollView ref={scrollRef}>{list}</ScrollView>;

listRef.current?.scrollToIndex({ index: 0 });
listRef.current?.scrollToItem({ item: rows[0], viewPosition: 0.5, viewOffset: 10 });
scrollRef.current?.scrollTo({ y: 10 });
mountDom(scrollView, document.createElement('div')).unmount();
Linking.addEventListener('url', ({ url }) => url.startsWith('/')).remove();

// @ts-expect-error ScrollView and FlatList expose different imperative methods.
<FlatList ref={scrollRef} data={rows} />;

const opacity = new Animated.Value(0);
const translation = opacity.interpolate({ inputRange: [0, 1], outputRange: [0, 100] });
const clamped = Animated.diffClamp(translation, 0, 48);
clamped.addListener(({ value }) => value.toFixed(2));
Animated.event([null, { dx: opacity }] as const)(null, { dx: 5 });
opacity.addListener(({ value }) => value.toFixed(2));
Animated.timing(opacity, { toValue: 1, useNativeDriver: false }).start();
<Animated.View style={[false, { opacity, transform: [{ translateX: translation }] }]} />;
<Animated.ScrollView ref={scrollRef} style={{ opacity }} />;
const AnimatedView = Animated.createAnimatedComponent(View);
<AnimatedView testID="animated" style={{ opacity }} />;
<View isolate testID="isolated" />;

const shared = createSharedContext({ count: 0 });
const [sharedValue, setSharedValue] = shared.useSharedState();
void sharedValue.count;
setSharedValue((prev) => ({ count: prev.count + 1 }));
<shared.Provider value={{ count: 2 }}>{null}</shared.Provider>;
<SubNavigator
  initialRoute="home"
  screens={{
    home: ({ params }) => <Text>{String(params.tab ?? '')}</Text>,
  }}
/>;
const subNav = useSubNavigation();
const subRoute = useSubRoute();
subNav.push('home', { tab: subRoute.name });

// @ts-expect-error Plain views take resolved style values.
<View style={{ opacity }} />;
