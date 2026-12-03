import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  DrawerLayoutAndroid,
  Easing,
  Linking,
  Modal,
  Pressable,
  ProgressBarAndroid,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
  useAnimatedValue,
} from 'react-native';
import { createURL, parse, useLinkingURL } from 'expo-linking';
import { router, useIsFocused, usePathname } from 'expo-router';
import { Action, Case, Note, Result, colors, styles } from './Kit';

export function OverlayDemos() {
  const [modal, setModal] = useState(false);
  const [status, setStatus] = useState('等待操作');
  const [refreshing, setRefreshing] = useState(false);
  const drawer = useRef<any>(null);
  return (
    <View style={styles.stack}>
      <Case title="Modal 弹层" description="预期：点击打开后出现遮罩和白色弹层；弹层内按钮和关闭按钮均可点击。">
        <Action
          id="modal-open"
          label="打开弹层"
          onPress={() => {
            setModal(true);
            setStatus('已请求打开');
          }}
        />
        <Result id="modal-result">{status}</Result>
        <Modal
          visible={modal}
          transparent
          onRequestClose={() => {
            setModal(false);
            setStatus('onRequestClose');
          }}
        >
          <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(18,34,54,0.36)' }}>
            <View style={{ padding: 20, borderRadius: 14, backgroundColor: '#fff', gap: 12 }}>
              <Text style={{ fontSize: 18, fontWeight: '700', color: colors.ink }}>Modal 测试</Text>
              <Text style={styles.muted}>弹层是页内视图，不是系统原生弹窗。</Text>
              <Action id="modal-inside" label="点击弹层内容" secondary onPress={() => setStatus('弹层内容已点击')} />
              <Action
                id="modal-close"
                label="关闭弹层"
                onPress={() => {
                  setModal(false);
                  setStatus('已关闭弹层');
                }}
              />
            </View>
          </View>
        </Modal>
        <Note>遮罩层级与系统返回键并非完整原生 Modal 语义。</Note>
      </Case>
      <Case
        title="DrawerLayoutAndroid"
        badge="近似实现"
        description="预期：打开后左侧显示菜单，关闭后恢复；滑动手势当前不可用。"
      >
        <DrawerLayoutAndroid
          ref={drawer}
          drawerWidth={150}
          style={{ height: 140, backgroundColor: '#edf3fb', borderRadius: 8, overflow: 'hidden' }}
          renderNavigationView={() => (
            <View style={{ padding: 12, gap: 10 }}>
              <Text style={styles.label}>抽屉内容</Text>
              <Action id="drawer-close" label="关闭" secondary onPress={() => drawer.current?.closeDrawer()} />
            </View>
          )}
        >
          <View style={{ padding: 12 }}>
            <Text style={styles.muted}>页内抽屉容器</Text>
          </View>
        </DrawerLayoutAndroid>
        <Action id="drawer-open" label="打开抽屉" onPress={() => drawer.current?.openDrawer()} />
      </Case>
      <Case
        title="ScrollView 与下拉刷新"
        badge="微信手势"
        description="预期：固定高度区域可独立滚动；微信端下拉后显示刷新回调。Web 预览不支持下拉刷新。"
      >
        <ScrollView
          testID="refresh-scroll"
          style={{ height: 120, backgroundColor: '#f5f8fc', borderRadius: 8 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                setStatus('已收到 onRefresh');
                setTimeout(() => setRefreshing(false), 500);
              }}
            />
          }
        >
          {Array.from({ length: 8 }, (_, index) => (
            <Text key={index} style={{ padding: 9, color: colors.ink }}>
              滚动内容 {index + 1}
            </Text>
          ))}
        </ScrollView>
        <Result id="refresh-result">{`刷新状态：${refreshing ? '刷新中' : status}`}</Result>
      </Case>
      <Case title="状态栏" badge="环境差异" description="点击后请求设置微信导航栏颜色；状态栏隐藏和原生层级不支持。">
        <View style={styles.row}>
          <Action
            id="status-light"
            label="浅色导航栏"
            secondary
            onPress={() => {
              StatusBar.setBackgroundColor('#ffffff');
              StatusBar.setBarStyle('dark-content');
              setStatus('已请求浅色导航栏');
            }}
          />
          <Action
            id="status-dark"
            label="深色导航栏"
            secondary
            onPress={() => {
              StatusBar.setBackgroundColor('#000000');
              StatusBar.setBarStyle('light-content');
              setStatus('已请求深色导航栏');
            }}
          />
        </View>
      </Case>
    </View>
  );
}

const headerHeight = 40;

function CollapsibleHeaderDemo() {
  const offset = useAnimatedValue(0);
  const translateY = useMemo(() => Animated.multiply(Animated.diffClamp(offset, 0, headerHeight), -1), [offset]);
  const scroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], { useNativeDriver: false });
  return (
    <Case title="滚动折叠标题栏" description="向下滚动隐藏标题栏。反向滚动时标题栏立即开始出现。">
      <View style={{ height: 160, overflow: 'hidden', borderRadius: 8, backgroundColor: colors.background }}>
        <ScrollView
          testID="animation-header-scroll"
          onScroll={scroll}
          contentContainerStyle={{ paddingTop: headerHeight }}
        >
          {Array.from({ length: 12 }, (_, index) => (
            <Text key={index} style={{ padding: 10 }}>{`列表项 ${index + 1}`}</Text>
          ))}
        </ScrollView>
        <Animated.View
          testID="animation-header"
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            zIndex: 1,
            height: headerHeight,
            justifyContent: 'center',
            paddingHorizontal: 10,
            backgroundColor: colors.primaryLight,
            transform: [{ translateY }],
          }}
        >
          <Text style={styles.label}>标题栏</Text>
        </Animated.View>
      </View>
    </Case>
  );
}

export function AnimationDemos() {
  const value = useRef(new Animated.Value(0)).current;
  const [current, setCurrent] = useState('0.00');
  const [state, setState] = useState('等待启动');
  const [progress, setProgress] = useState(0.35);
  useEffect(() => {
    const id = value.addListener(({ value: next }) => setCurrent(next.toFixed(2)));
    return () => {
      value.removeListener(id);
      value.stopAnimation();
    };
  }, [value]);
  const run = () => {
    value.setValue(0);
    setState('运行中');
    Animated.timing(value, {
      toValue: 1,
      duration: 900,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start(({ finished }) => setState(finished ? '完成回调' : '已停止'));
  };
  return (
    <View style={styles.stack}>
      <Case
        title="Animated.timing / 插值"
        badge="JS 驱动"
        description="预期：色块从左向右移动并逐渐显现，数值从 0 到 1，结束后显示完成回调。"
      >
        <View style={{ height: 70, backgroundColor: '#edf3fb', borderRadius: 8, padding: 8 }}>
          <Animated.View
            testID="animated-box"
            style={{
              width: 48,
              height: 48,
              borderRadius: 10,
              backgroundColor: '#2362db',
              opacity: value,
              transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [0, 120] }) }],
            }}
          />
        </View>
        <View style={styles.row}>
          <Action id="animation-start" label="播放" onPress={run} />
          <Action
            id="animation-stop"
            label="停止"
            secondary
            onPress={() => value.stopAnimation(() => setState('已停止'))}
          />
          <Action
            id="animation-reset"
            label="重置"
            secondary
            onPress={() => {
              value.stopAnimation();
              value.setValue(0);
              setState('已重置');
            }}
          />
        </View>
        <Result id="animation-result">{`${state} · value=${current}`}</Result>
        <Note>每帧通过 JS 和 setData 更新；不支持 native driver、worklet 或完整 Reanimated。</Note>
      </Case>
      <CollapsibleHeaderDemo />
      <Case
        title="ActivityIndicator 与 ProgressBarAndroid"
        description="预期：加载指示器持续旋转；点击按钮后进度条从 35% 变为 80%。"
      >
        <View style={styles.row}>
          <ActivityIndicator size="small" color="#2362db" />
          <ActivityIndicator size="large" color="#10a176" />
          <Text style={styles.muted}>小 / 大</Text>
        </View>
        <ProgressBarAndroid testID="progress-bar" indeterminate={false} progress={progress} color="#2362db" />
        <View style={styles.row}>
          <Action
            id="progress-toggle"
            label="切换进度"
            secondary
            onPress={() => setProgress(progress === 0.35 ? 0.8 : 0.35)}
          />
          <Text testID="progress-result" style={styles.label}>{`${Math.round(progress * 100)}%`}</Text>
        </View>
      </Case>
    </View>
  );
}

export function RouteDemos() {
  const pathname = usePathname();
  const focused = useIsFocused();
  const [before, setBefore] = useState(0);
  return (
    <View style={styles.stack}>
      <Case
        title="Expo Router / 动态路由"
        description="预期：进入详情页后显示 id=42、source=showcase；返回后本页计数和 focus 状态可检查。"
      >
        <Result id="route-current">{`路径：${pathname} · focus：${focused ? 'true' : 'false'} · 本页计数：${before}`}</Result>
        <View style={styles.row}>
          <Action id="route-count" label="增加本页计数" secondary onPress={() => setBefore((count) => count + 1)} />
          <Action
            id="route-push"
            label="打开详情 /detail/42"
            onPress={() => router.push({ pathname: '/detail/[id]', params: { id: '42', source: 'showcase' } })}
          />
        </View>
        <Note>微信页面栈上限为 10；各页面的 Layout 和 Provider 各自挂载，不共享组件状态。</Note>
      </Case>
      <EntryLinkCase />
    </View>
  );
}

function EntryLinkCase() {
  const [label, setLabel] = useState('周末 A+B&家');
  const [initial, setInitial] = useState('尚未读取');
  const latest = useLinkingURL();
  const sample = createURL('pages/case/_id_', { queryParams: { id: 'route', label } });
  const decoded = parse(sample).queryParams?.label;
  const entryLabel = latest ? parse(latest).queryParams?.label : undefined;

  const readInitial = async () => {
    try {
      setInitial((await Linking.getInitialURL()) ?? '当前环境没有微信冷启动入口');
    } catch (error) {
      setInitial(`读取失败 · ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <Case title="入口链接与参数编码" description="查看微信的启动参数，或用中文、空格和分隔符测试链接编码。">
      <Action id="entry-read" label="读取冷启动入口" onPress={readInitial} />
      <Result id="entry-initial">{initial}</Result>
      <Text style={styles.label}>Expo Linking 最近入口</Text>
      <Result id="entry-latest">
        {latest ? `${latest}\n入口标签 · ${entryLabel ?? '未提供'}` : '当前环境没有微信入口'}
      </Result>
      <Text style={styles.label}>用于编码的标签</Text>
      <TextInput testID="entry-label" value={label} onChangeText={setLabel} style={styles.field} />
      <Result id="entry-encoded">{sample}</Result>
      <Result id="entry-decoded">{`解码后的标签 · ${decoded || '（空）'}`}</Result>
      <Note>
        可在微信开发者工具的自定义编译中设置启动页面 pages/case/_id_ 和参数 id=route&amp;label=hello%20world。Web
        预览可测试编码和解码。
      </Note>
    </Case>
  );
}
