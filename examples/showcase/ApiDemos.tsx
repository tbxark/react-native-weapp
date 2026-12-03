import { useContext, useEffect, useRef, useState, type ElementRef } from 'react';
import {
  Alert,
  Appearance,
  AppState,
  Dimensions,
  Keyboard,
  Linking,
  PixelRatio,
  Share,
  Text,
  TextInput,
  ToastAndroid,
  useColorScheme,
  useWindowDimensions,
  Vibration,
  View,
  processColor,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import * as Localization from 'expo-localization';
import { Constants } from 'expo-constants';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as SplashScreen from 'expo-splash-screen';
import { setStatusBarBackgroundColor, setStatusBarStyle } from 'expo-status-bar';
import { getBackgroundColorAsync, setBackgroundColorAsync } from 'expo-system-ui';
import { initialWindowMetrics, SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Case, Action, Result, Note, styles, colors } from './Kit';
import EcosystemDemos from './EcosystemDemos';

declare const wx:
  | undefined
  | {
      showModal?: unknown;
      showActionSheet?: unknown;
      onWindowResize?: unknown;
      onKeyboardHeightChange?: unknown;
      vibrateShort?: unknown;
      vibrateLong?: unknown;
      showToast?: unknown;
      chooseMedia?: unknown;
      setStorageSync?: unknown;
      getStorageSync?: unknown;
      removeStorageSync?: unknown;
      setClipboardData?: (options: { data: string; success?: () => void; fail?: (error: unknown) => void }) => void;
    };

const STORAGE_KEY = 'rnw-showcase:probe';
const SAMPLE_URL = 'https://example.com/';
const COPY_TEXT = 'React Native WeApp showcase probe';
const wxApi = () => (typeof wx === 'undefined' ? undefined : wx);
const hasWxMethod = (method: keyof NonNullable<typeof wx>) => typeof wxApi()?.[method] === 'function';

function errorText(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'errMsg' in error) return String(error.errMsg);
  return String(error);
}

function DeviceCase() {
  const window = useWindowDimensions();
  const scheme = useColorScheme();
  const insetsContext = useContext(SafeAreaInsetsContext);
  const frameContext = useContext(SafeAreaFrameContext);
  const insets = insetsContext ?? initialWindowMetrics?.insets;
  const frame = frameContext ?? initialWindowMetrics?.frame;
  const [appEvent, setAppEvent] = useState('尚未收到 AppState change');
  const [themeEvent, setThemeEvent] = useState('尚未收到 Appearance change');
  const [resizeEvent, setResizeEvent] = useState('尚未收到 Dimensions change');
  const [, refresh] = useState(0);

  useEffect(() => {
    const dimensions = Dimensions.addEventListener('change', ({ window: next }) => {
      setResizeEvent(`收到 Dimensions change：${next.width} × ${next.height}`);
    });
    const appearance = Appearance.addChangeListener(({ colorScheme }) => {
      setThemeEvent(`收到 Appearance change：${colorScheme ?? '未知'}`);
    });
    const app = AppState.addEventListener('change', (next) => {
      setAppEvent(`收到 AppState change：${next}`);
    });
    return () => {
      dimensions.remove();
      appearance.remove();
      app.remove();
    };
  }, []);

  const screen = Dimensions.get('screen');
  const currentWindow = Dimensions.get('window');
  return (
    <Case
      title="设备、窗口与安全区"
      description="改变窗口、主题或切换前后台，观察数值及真实事件；刷新仅重新读取当前快照。"
      badge="实时 / 快照"
    >
      <Result id="api-device-result">{`环境：${wxApi() ? 'wx 存在' : '无 wx（Web 预览或其他环境）'}\nuseWindowDimensions：${window.width} × ${window.height}，scale ${window.scale}，fontScale ${window.fontScale}\nDimensions.window：${currentWindow.width} × ${currentWindow.height}；screen：${screen.width} × ${screen.height}\nPixelRatio：${PixelRatio.get()}；fontScale：${PixelRatio.getFontScale()}；10 布局单位 → ${PixelRatio.getPixelSizeForLayoutSize(10)} 像素；10.3 取整 → ${PixelRatio.roundToNearestPixel(10.3)}\n主题 hook：${scheme ?? '未知'}；Appearance 快照：${Appearance.getColorScheme() ?? '未知'}\nAppState：${AppState.currentState ?? '未知'}\n安全区来源：${insetsContext ? 'Provider' : initialWindowMetrics ? 'initialWindowMetrics（初始快照）' : '不可用'}\ninsets：${insets ? `上 ${insets.top} / 右 ${insets.right} / 下 ${insets.bottom} / 左 ${insets.left}` : '不可用'}\nframe：${frame ? `${frame.x}, ${frame.y}, ${frame.width} × ${frame.height}` : '不可用'}`}</Result>
      <Result id="api-device-events-result">{`${resizeEvent}\n${themeEvent}\n${appEvent}`}</Result>
      <Action id="api-device-refresh" label="刷新设备快照" onPress={() => refresh((value) => value + 1)} secondary />
      <Note>
        Provider 会随窗口更新尺寸。Web 预览响应窗口尺寸和标签页可见性变化，安全区 inset 为
        0。小程序前后台状态由应用生命周期提供，默认导航栏下顶部 inset 为 0。
      </Note>
    </Case>
  );
}

function LocalizationCase() {
  let result: string;
  try {
    const locale = Localization.getLocales()[0];
    const calendar = Localization.getCalendars()[0];
    result = `语言：${locale?.languageTag ?? '未知'}；地区：${locale?.regionCode ?? '未知'}；方向：${locale?.textDirection ?? '未知'}\n日历：${calendar?.calendar ?? '未知'}；时区：${calendar?.timeZone ?? '未知'}；24 小时制：${String(calendar?.uses24hourClock ?? '未知')}`;
  } catch (error) {
    result = `读取失败：${errorText(error)}`;
  }
  return (
    <Case title="Expo Localization" description="读取语言与日历快照，不申请权限；显示值应与系统设置比较。" badge="近似">
      <Result id="api-localization-result">{result}</Result>
      <Note>shim 的地区、方向和日历字段可能是默认值；无 wx 时语言可能回退到 en-US，不代表浏览器真实语言。</Note>
    </Case>
  );
}

function AlertCase() {
  const [result, setResult] = useState('尚未调用；尚无回调');
  const modal = () => {
    setResult('已请求双按钮 Alert，等待按钮回调；关闭或失败不一定有回调');
    try {
      Alert.alert(
        '兼容层诊断',
        '请选择一个按钮，检查下方回调。',
        [
          { text: '取消', style: 'cancel', onPress: () => setResult('收到 Alert 取消按钮 onPress 回调') },
          { text: '确认', onPress: () => setResult('收到 Alert 确认按钮 onPress 回调') },
        ],
        { onDismiss: () => setResult('收到 Alert onDismiss 回调') },
      );
    } catch (error) {
      setResult(`Alert 调用抛错：${errorText(error)}`);
    }
  };
  const sheet = () => {
    setResult('已请求三选项 Alert，等待选项或 onDismiss 回调');
    try {
      Alert.alert(
        '操作选项',
        '请选择一项或取消。',
        [
          { text: '选项一', onPress: () => setResult('收到选项一 onPress 回调') },
          { text: '选项二', onPress: () => setResult('收到选项二 onPress 回调') },
          { text: '选项三', onPress: () => setResult('收到选项三 onPress 回调') },
        ],
        { onDismiss: () => setResult('收到三选项 Alert onDismiss 回调') },
      );
    } catch (error) {
      setResult(`Alert 调用抛错：${errorText(error)}`);
    }
  };
  return (
    <Case
      title="Alert 回调"
      description="显式打开弹窗或三选项；只有按钮 / dismiss 回调到达才显示收到回调。"
      badge="交互"
    >
      <View style={styles.row}>
        <Action id="api-alert-open" label="打开双按钮 Alert" onPress={modal} />
        <Action id="api-alert-sheet" label="打开三选项 Alert" onPress={sheet} secondary />
      </View>
      <Result id="api-alert-result">{result}</Result>
      <Note>
        小程序双按钮映射 showModal，三选项映射 showActionSheet；双按钮关闭或失败未必触发 onDismiss。Web
        三选项可能仅显示提示而无选项回调。
      </Note>
    </Case>
  );
}

function KeyboardCase() {
  const input = useRef<ElementRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const [focusResult, setFocusResult] = useState('尚无输入框焦点回调');
  const [keyboardResult, setKeyboardResult] = useState('尚无键盘显示 / 隐藏回调');
  const [request, setRequest] = useState('尚未请求聚焦或收起');
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardResult(`收到 keyboardDidShow：高度 ${event?.endCoordinates?.height ?? '未知'}`);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardResult('收到 keyboardDidHide'));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <Case
      title="Keyboard 与输入焦点"
      description="点击聚焦或输入框，再点击收起；分别检查焦点和键盘高度事件。"
      badge="交互"
    >
      <TextInput
        ref={input}
        testID="api-keyboard-input"
        value={text}
        onChangeText={setText}
        onFocus={() => setFocusResult('收到 TextInput onFocus 回调')}
        onBlur={() => setFocusResult('收到 TextInput onBlur 回调')}
        placeholder="输入非敏感测试文本"
        style={[styles.sample, { color: colors.ink, minHeight: 42 }]}
      />
      <View style={styles.row}>
        <Action
          id="api-keyboard-focus"
          label="请求聚焦"
          onPress={() => {
            if (!input.current) {
              setRequest('输入框引用不可用');
              return;
            }
            try {
              setRequest('已请求聚焦；等待 onFocus 和键盘事件');
              input.current.focus();
            } catch (error) {
              setRequest(`聚焦调用抛错：${errorText(error)}`);
            }
          }}
        />
        <Action
          id="api-keyboard-dismiss"
          label="请求收起键盘"
          secondary
          onPress={() => {
            try {
              setRequest('已调用 Keyboard.dismiss；等待键盘隐藏或失焦回调');
              Keyboard.dismiss();
            } catch (error) {
              setRequest(`收起调用抛错：${errorText(error)}`);
            }
          }}
        />
      </View>
      <Result id="api-keyboard-result">{`${request}\n${focusResult}\n${keyboardResult}`}</Result>
      <Note>{`输入框焦点不等于软键盘已弹出；${hasWxMethod('onKeyboardHeightChange') ? '已检测到 wx 键盘高度监听' : 'wx 键盘高度监听不可用，Web 中键盘事件可能无回调'}。收起调用本身没有完成回调。`}</Note>
    </Case>
  );
}

function FeedbackCase() {
  const [vibration, setVibration] = useState('尚未请求振动；RN Vibration 不提供完成回调');
  const [haptic, setHaptic] = useState('尚未请求 Haptics');
  const [toast, setToast] = useState('尚未请求 Toast');
  const shortAvailable = hasWxMethod('vibrateShort');
  const longAvailable = hasWxMethod('vibrateLong');
  const runVibration = (duration: number) => {
    try {
      Vibration.vibrate(duration);
      setVibration(`已请求 ${duration <= 100 ? '短' : '长'}振动；无完成回调，请在真机感受，不能据此判定成功`);
    } catch (error) {
      setVibration(`振动调用抛错：${errorText(error)}`);
    }
  };
  const runHaptic = async () => {
    setHaptic('已请求 Expo Haptics，等待 Promise；硬件效果仍需真机确认');
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setHaptic('Haptics Promise 已返回；shim 不等待硬件回调，不能证明实际振动');
    } catch (error) {
      setHaptic(`Haptics 调用失败：${errorText(error)}`);
    }
  };
  return (
    <Case
      title="Vibration、Haptics 与 Toast"
      description="仅点击时触发短 / 长振动、触觉或提示；观察真机效果，返回值不是硬件回调。"
      badge="真机验证"
    >
      <View style={styles.row}>
        <Action id="api-vibration-short" label="短振动" disabled={!shortAvailable} onPress={() => runVibration(50)} />
        <Action
          id="api-vibration-long"
          label="长振动"
          disabled={!longAvailable}
          onPress={() => runVibration(400)}
          secondary
        />
        <Action
          id="api-vibration-cancel"
          label="取消振动"
          secondary
          onPress={() => {
            try {
              Vibration.cancel();
              setVibration('已调用 cancel；shim 是 no-op，无停止回调');
            } catch (error) {
              setVibration(`取消调用抛错：${errorText(error)}`);
            }
          }}
        />
        <Action
          id="api-haptics-impact"
          label="轻触觉"
          disabled={!shortAvailable}
          secondary
          onPress={() => {
            void runHaptic();
          }}
        />
        <Action
          id="api-toast-show"
          label="显示 Toast"
          disabled={!hasWxMethod('showToast')}
          secondary
          onPress={() => {
            try {
              ToastAndroid.show('兼容层 Toast 测试', ToastAndroid.SHORT);
              setToast('已请求 Toast；无完成回调，请观察屏幕');
            } catch (error) {
              setToast(`Toast 调用抛错：${errorText(error)}`);
            }
          }}
        />
      </View>
      <Result id="api-vibration-result">{`${shortAvailable || longAvailable ? 'wx 振动 API 部分或全部可用' : 'wx 振动 API 不可用'}\n${vibration}`}</Result>
      <Result id="api-haptics-result">{shortAvailable ? haptic : 'wx.vibrateShort 不可用；Haptics 按钮不可用'}</Result>
      <Result id="api-toast-result">
        {hasWxMethod('showToast') ? toast : 'wx.showToast 不可用；Toast 按钮不可用'}
      </Result>
      <Note>
        小程序忽略复杂振动模式，cancel 为 no-op；Web 缺少 wx 时这些 shim
        不产生效果。静音、系统设置及模拟器也可能影响实际反馈。
      </Note>
    </Case>
  );
}

function StorageCase() {
  const [value, setValue] = useState('showcase probe');
  const [result, setResult] = useState('尚未访问测试键');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const run = async (operation: 'write' | 'read' | 'remove') => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setResult(`正在${operation === 'write' ? '写入' : operation === 'read' ? '读取' : '删除'}隔离测试键…`);
    try {
      if (operation === 'write') {
        await AsyncStorage.setItem(STORAGE_KEY, value);
        setResult('写入 Promise 已返回；请点击读取验证，返回本身不证明持久化');
      } else if (operation === 'read') {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        setResult(
          stored === null ? '读取返回 null：测试键不存在或后端未返回值' : `读取返回：${JSON.stringify(stored)}`,
        );
      } else {
        await AsyncStorage.removeItem(STORAGE_KEY);
        setResult('删除 Promise 已返回；请点击读取确认是否为 null');
      }
    } catch (error) {
      setResult(`存储操作失败：${errorText(error)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const backend = hasWxMethod('setStorageSync')
    ? `wx 存储（读取 ${hasWxMethod('getStorageSync') ? '可用' : '不可用'}，删除 ${hasWxMethod('removeStorageSync') ? '可用' : '不可用'}）`
    : '内存回退（页面 / 进程结束后不保证保留）';
  return (
    <Case
      title="AsyncStorage 隔离键"
      description="输入普通测试值，分别写入、读取及删除；只操作 rnw-showcase:probe。"
      badge="隔离"
    >
      <TextInput
        testID="api-storage-input"
        value={value}
        onChangeText={setValue}
        placeholder="非敏感测试值"
        style={[styles.sample, { color: colors.ink, minHeight: 42 }]}
      />
      <View style={styles.row}>
        <Action
          id="api-storage-write"
          label="写入测试键"
          disabled={busy}
          onPress={() => {
            void run('write');
          }}
        />
        <Action
          id="api-storage-read"
          label="读取测试键"
          disabled={busy}
          secondary
          onPress={() => {
            void run('read');
          }}
        />
        <Action
          id="api-storage-remove"
          label="删除测试键"
          disabled={busy}
          secondary
          onPress={() => {
            void run('remove');
          }}
        />
      </View>
      <Result id="api-storage-result">{`后端：${backend}\n${result}`}</Result>
      <Note>
        写入会覆盖此固定测试键的旧值；不会枚举、清空或访问其他键。Web 无 wx 时使用内存，不是持久存储；不要输入凭证。
      </Note>
    </Case>
  );
}

function VisualCase() {
  const parsed = processColor('#2362db');
  const transparent = processColor('rgba(16, 121, 90, 0.5)');
  return (
    <Case
      title="颜色、渐变与静态 SVG"
      description="预期看到蓝绿渐变及蓝色圆形图标；颜色数值仅展示 processColor 的返回值。"
      badge="视觉检查"
    >
      <LinearGradient
        testID="api-gradient"
        colors={['#2362db', '#10795a']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ minHeight: 72, borderRadius: 8, padding: 12, justifyContent: 'center' }}
      >
        <Text style={{ color: '#ffffff', fontWeight: '700' }}>蓝 → 绿渐变</Text>
      </LinearGradient>
      <View style={styles.row}>
        <Svg testID="api-svg" width={56} height={56} viewBox="0 0 56 56">
          <Rect x={1} y={1} width={54} height={54} rx={12} fill="#edf4ff" />
          <Circle cx={28} cy={28} r={17} fill="#2362db" />
          <Path
            d="M19 28 L25 34 L38 21"
            fill="none"
            stroke="#ffffff"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
        <Text style={styles.muted}>静态 SVG：蓝色圆形及白色勾</Text>
      </View>
      <Result id="api-color-result">{`processColor(#2362db)：${String(parsed)}\nprocessColor(rgba)：${String(transparent)}\n不支持的颜色：${String(processColor('not-a-color'))}`}</Result>
      <Note>渐变和 SVG 需要人工检查；有节点不等于成功绘制。SVG shim 为静态图，不验证手势、动画或复杂滤镜。</Note>
    </Case>
  );
}

function ImagePickerCase() {
  const [result, setResult] = useState('尚未打开相册');
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);
  const pick = async () => {
    if (pendingRef.current) return;
    if (!hasWxMethod('chooseMedia')) {
      setResult('wx.chooseMedia 不可用，无法打开相册');
      return;
    }
    pendingRef.current = true;
    setPending(true);
    setResult('正在等待相册返回；可能出现系统授权提示，模拟器可能永不返回');
    timer.current = setTimeout(() => {
      if (mounted.current && pendingRef.current)
        setResult(
          '仍在等待相册回调；模拟器可能永不返回。卸载或重载页面可重置等待，但不会取消原生操作；不能视为取消或成功',
        );
    }, 8000);
    try {
      const response = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
      });
      if (!mounted.current) return;
      if (response.canceled) setResult('收到相册取消结果');
      else if (response.assets?.length && response.assets[0].uri) {
        const asset = response.assets[0];
        setResult(
          `收到相册成功结果：${response.assets.length} 项；首项 ${asset.width ?? '?'} × ${asset.height ?? '?'}。未上传或显示文件路径。`,
        );
      } else setResult('收到未取消结果，但没有素材或有效 URI；不能判定选择成功');
    } catch (error) {
      if (mounted.current) setResult(`相册返回错误：${errorText(error)}`);
    } finally {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      pendingRef.current = false;
      if (mounted.current) setPending(false);
    }
  };
  const available = hasWxMethod('chooseMedia');
  return (
    <Case
      title="Expo Image Picker（可选）"
      description="仅点击时打开相册；可能触发系统权限。取消、成功、错误和未返回分别显示。"
      badge="权限"
    >
      <Action
        id="api-picker-open"
        label={pending ? '等待相册返回…' : '选择一张相册图片'}
        disabled={!available || pending}
        onPress={() => {
          void pick();
        }}
      />
      <Result id="api-picker-result">
        {available ? result : 'wx.chooseMedia 不可用（包括 Web 预览）；相册选择不可用'}
      </Result>
      <Note>
        不预先请求或读取权限；shim 的权限查询可能直接返回
        granted，不能当作真实授权。返回仅检查素材元数据，不上传图片；模拟器可能不回调。
      </Note>
    </Case>
  );
}

function ExternalCase() {
  const [link, setLink] = useState('尚未检查或调用 Linking');
  const [share, setShare] = useState('尚未调用 Share');
  const [copy, setCopy] = useState('尚未写入剪贴板');
  const clipboardAvailable = hasWxMethod('setClipboardData');
  const canOpen = async () => {
    setLink('正在检查 canOpenURL…');
    try {
      setLink(
        `canOpenURL 返回 ${String(await Linking.canOpenURL(SAMPLE_URL))}；shim 返回 false，不代表真实外部打开能力`,
      );
    } catch (error) {
      setLink(`canOpenURL 失败：${errorText(error)}`);
    }
  };
  const open = async () => {
    setLink('正在调用 openURL；小程序不支持打开外部链接');
    try {
      await Linking.openURL(SAMPLE_URL);
      setLink('openURL Promise 已返回');
    } catch (error) {
      setLink(`openURL 失败：${errorText(error)}`);
    }
  };
  const shareText = async () => {
    setShare('正在调用 Share；小程序 shim 会尝试写入剪贴板');
    try {
      const response = await Share.share({ message: `${COPY_TEXT} ${SAMPLE_URL}` });
      setShare(`Share 返回 action=${String(response.action)}；shim 仅尝试复制，不代表已打开分享面板或分享成功`);
    } catch (error) {
      setShare(`Share 失败：${errorText(error)}`);
    }
  };
  const copyText = () => {
    const api = wxApi();
    if (typeof api?.setClipboardData !== 'function') {
      setCopy('wx.setClipboardData 不可用，未写入剪贴板');
      return;
    }
    setCopy('已请求写入剪贴板，等待 wx 回调');
    try {
      api.setClipboardData({
        data: COPY_TEXT,
        success: () => setCopy('收到 wx.setClipboardData success 回调'),
        fail: (error) => setCopy(`收到剪贴板失败回调：${errorText(error)}`),
      });
    } catch (error) {
      setCopy(`剪贴板调用抛错：${errorText(error)}`);
    }
  };
  return (
    <Case
      title="外部链接、分享与剪贴板"
      description="仅按钮触发；分享和复制会尝试覆盖剪贴板，不会自动联网。"
      badge="会写剪贴板"
    >
      <View style={styles.row}>
        <Action
          id="api-link-can-open"
          label="检查 canOpenURL"
          secondary
          onPress={() => {
            void canOpen();
          }}
        />
        <Action
          id="api-link-open"
          label="检查 openURL"
          onPress={() => {
            void open();
          }}
        />
        <Action
          id="api-share"
          label="分享 → 剪贴板"
          disabled={!clipboardAvailable}
          secondary
          onPress={() => {
            void shareText();
          }}
        />
        <Action
          id="api-clipboard-copy"
          label="复制测试文本"
          disabled={!clipboardAvailable}
          secondary
          onPress={copyText}
        />
      </View>
      <Result id="api-link-result">{link}</Result>
      <Result id="api-share-result">{share}</Result>
      <Result id="api-clipboard-result">
        {clipboardAvailable ? copy : 'wx.setClipboardData 不可用；分享 / 复制按钮不可用，未写入剪贴板'}
      </Result>
      <Note>
        小程序不支持 Linking.openURL，调用会报错而不会复制链接。Share.share
        会尝试复制但不打开系统分享面板；直接复制只报告 wx 回调。
      </Note>
    </Case>
  );
}

function ExpoSystemCase() {
  const [status, setStatus] = useState('尚未请求系统外观操作');
  const [background, setBackground] = useState('尚未读取');
  const setNav = (style: 'light' | 'dark') => {
    setStatusBarStyle(style);
    setStatusBarBackgroundColor(style === 'dark' ? '#000000' : '#ffffff');
    setStatus('已请求设置微信导航栏颜色');
  };
  const setBackgroundColor = async () => {
    setStatus('正在设置窗口背景色');
    try {
      await setBackgroundColorAsync('#eef5ff');
      const value = await getBackgroundColorAsync();
      setBackground(`shim 记忆值：${String(value)}`);
      setStatus('背景色 Promise 已返回；小程序背景色支持程度需视觉确认');
    } catch (error) {
      setStatus(`背景色设置失败：${errorText(error)}`);
    }
  };
  const hideSplash = async () => {
    try {
      await SplashScreen.hideAsync();
      setStatus('SplashScreen.hideAsync 已返回；shim 为 no-op，不能控制微信启动页');
    } catch (error) {
      setStatus(`SplashScreen 调用失败：${errorText(error)}`);
    }
  };
  return (
    <Case
      title="Expo 系统外观与常量"
      description="按钮会请求导航栏/窗口背景操作；玻璃效果和启动屏是占位能力。"
      badge="有副作用"
    >
      <Result id="expo-system-result">{`Constants：platform=${Constants.platform ? 'weapp' : '未提供'} · deviceName=${Constants.deviceName ?? '未知'} · statusBarHeight=${String(Constants.statusBarHeight)}\nexpoConfig.version=${String(Constants.expoConfig?.version ?? '未配置')}\n液态玻璃可用：${String(isLiquidGlassAvailable())}\n${status}\n窗口背景：${background}`}</Result>
      <GlassView
        testID="expo-glass"
        glassEffectStyle="regular"
        tintColor="#dcecff"
        style={{ padding: 10, borderRadius: 8, backgroundColor: '#eef5ff' }}
      >
        <Text style={styles.muted}>GlassView：普通 View 透传</Text>
      </GlassView>
      <View style={styles.row}>
        <Action id="expo-status-light" label="浅色导航栏" secondary onPress={() => setNav('light')} />
        <Action id="expo-status-dark" label="深色导航栏" secondary onPress={() => setNav('dark')} />
        <Action
          id="expo-system-background"
          label="设置窗口背景"
          secondary
          onPress={() => {
            void setBackgroundColor();
          }}
        />
        <Action
          id="expo-splash-hide"
          label="调用 hideAsync"
          secondary
          onPress={() => {
            void hideSplash();
          }}
        />
      </View>
      <Note>导航栏设置会立即改变微信界面；玻璃效果和启动屏不会产生原生效果，系统背景色的实际表现需观察页面外围。</Note>
    </Case>
  );
}

function LimitationsCase() {
  return (
    <Case
      title="明确不支持或不安全的 shim"
      description="以下仅说明边界，不触发手势、凭证存取或其他副作用，也不将空实现标记为成功。"
      badge="限制"
    >
      <Result id="api-limitations-result">
        {
          'SecureStore：小程序不提供安全存储，isAvailableAsync() 为 false，读写操作会报错。\nGesture Handler：手势构造器 / detector 不触发手势回调。\nScreens：组件透传，enableScreens 等为 no-op，无原生屏幕能力。\nReanimated：不受支持，不验证或报告成功。'
        }
      </Result>
    </Case>
  );
}

export default function ApiDemos() {
  return (
    <View style={styles.stack}>
      <DeviceCase />
      <LocalizationCase />
      <AlertCase />
      <KeyboardCase />
      <FeedbackCase />
      <StorageCase />
      <VisualCase />
      <EcosystemDemos />
      <ImagePickerCase />
      <ExternalCase />
      <ExpoSystemCase />
      <LimitationsCase />
    </View>
  );
}
