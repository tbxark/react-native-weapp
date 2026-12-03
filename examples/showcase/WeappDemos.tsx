import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { router, useIsFocused } from 'expo-router';
import { WeappButton, checkSession, login } from 'react-native-weapp/wx';
import { Action, Case, Note, Result, colors, styles } from './Kit';

declare const wx: any;
declare const getCurrentPages: undefined | (() => { route: string }[]);

const wxApi = (): any => (typeof wx === 'undefined' ? undefined : wx);
const inWeapp = () => wxApi() !== undefined;

function errorText(error: unknown) {
  if (error && typeof error === 'object' && 'errMsg' in error) return String((error as { errMsg: unknown }).errMsg);
  if (error instanceof Error) return error.message;
  return String(error);
}

function callWx<T = any>(method: string, options: Record<string, unknown> = {}): Promise<T> {
  const api = wxApi();
  if (typeof api?.[method] !== 'function')
    return Promise.reject(new Error(`wx.${method} 不可用（Web 预览或基础库过低）`));
  return new Promise((resolve, reject) => {
    api[method]({ ...options, success: resolve, fail: reject });
  });
}

function readWx(method: string): any {
  const api = wxApi();
  if (typeof api?.[method] !== 'function') return undefined;
  try {
    return api[method]();
  } catch {
    return undefined;
  }
}

// Credentials are single-use secrets for the app's own server; the showcase only reports that one arrived.
const hidden = (value: unknown) => (typeof value === 'string' && value ? `存在（${value.length} 字符，已隐藏）` : '无');

// Runs one async probe per click and ignores results that arrive after the case unmounts.
function useProbe(initial: string) {
  const [text, setText] = useState(initial);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback((pending: string, task: () => string | Promise<string>) => {
    setText(pending);
    Promise.resolve()
      .then(task)
      .then(
        (value) => {
          if (alive.current) setText(value);
        },
        (error) => {
          if (alive.current) setText(`失败：${errorText(error)}`);
        },
      );
  }, []);
  return [text, run, setText] as const;
}

function NativeButton({
  id,
  label,
  secondary,
  ...props
}: { id: string; label: string; secondary?: boolean } & Record<string, any>) {
  return (
    <WeappButton testID={id} style={[wxButton.base, secondary && wxButton.secondary]} {...props}>
      <Text style={[wxButton.text, secondary && wxButton.secondaryText]}>{label}</Text>
    </WeappButton>
  );
}

const wxButton = {
  base: {
    margin: 0,
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: colors.primaryLight },
  text: { color: '#ffffff', fontSize: 13, lineHeight: 20, fontWeight: '700' },
  secondaryText: { color: colors.primary },
} as const;

const scopeNames: Record<string, string> = {
  'scope.userLocation': '位置',
  'scope.camera': '摄像头',
  'scope.record': '麦克风',
  'scope.writePhotosAlbum': '保存到相册',
  'scope.userInfo': '用户信息',
  'scope.address': '通讯地址',
  'scope.invoiceTitle': '发票抬头',
  'scope.werun': '微信运动',
  'scope.bluetooth': '蓝牙',
};

function describeAuth(setting: unknown) {
  if (!setting || typeof setting !== 'object') return '未返回 authSetting';
  const entries = Object.entries(setting as Record<string, unknown>);
  if (!entries.length) return '尚无授权记录：本小程序还没有请求过任何 scope';
  return entries
    .map(
      ([scope, value]) =>
        `${scopeNames[scope] ?? scope}：${value === true ? '已允许' : value === false ? '已拒绝' : String(value)}`,
    )
    .join('\n');
}

const pendingNative = (event: string) => (inWeapp() ? `已点击，等待 ${event}` : `已点击；Web 预览不派发 ${event}`);

function LoginCase() {
  const [result, run] = useProbe('尚未调用');
  return (
    <Case
      title="登录 code 与 session"
      badge="凭据"
      description="获取 wx.login 的登录 code 并检查 session_key；只显示 code 长度，不发送到任何服务端。"
    >
      <View style={styles.row}>
        <Action
          id="wx-login"
          label="获取登录 code"
          onPress={() =>
            run(
              '已调用 login，等待微信返回',
              async () => `已获得登录 code：${(await login()).length} 字符（内容已隐藏，未发送）`,
            )
          }
        />
        <Action
          id="wx-check-session"
          label="检查 session_key"
          secondary
          onPress={() =>
            run('已调用 checkSession，等待微信返回', async () => {
              await checkSession();
              return 'checkSession 成功：最近一次登录 code 对应的 session_key 仍有效';
            })
          }
        />
      </View>
      <Result id="wx-login-result">{result}</Result>
      <Note>
        登录 code 5 分钟内单次有效，只能由自己的服务端调用 code2Session 换取。checkSession
        不检查服务端登录态，也不会自动登录。Web 预览中两者都会拒绝。
      </Note>
    </Case>
  );
}

function AvatarCase() {
  const [avatar, setAvatar] = useState('');
  const [result, setResult] = useState('尚未收到 onChooseAvatar');
  return (
    <Case
      title="头像选择"
      badge="开放按钮"
      description="点击按钮选择微信头像或相册图片；预期收到临时路径并在右侧显示圆形头像。"
    >
      <View style={styles.row}>
        <NativeButton
          id="wx-avatar"
          label="选择头像"
          openType="chooseAvatar"
          onPress={() => setResult(pendingNative('onChooseAvatar'))}
          onChooseAvatar={({ nativeEvent }: { nativeEvent: { avatarUrl: string } }) => {
            setAvatar(nativeEvent.avatarUrl);
            setResult(`收到 onChooseAvatar：${nativeEvent.avatarUrl}`);
          }}
        />
        {avatar ? (
          <Image
            testID="wx-avatar-image"
            source={{ uri: avatar }}
            style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.line }}
          />
        ) : (
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.line }} />
        )}
      </View>
      <Result id="wx-avatar-result">{result}</Result>
      <Note>
        需要基础库 2.21.2+；2.24.4 起内容安全检查不通过时不回调。头像是临时文件，长期使用需上传到自己的服务端。
      </Note>
    </Case>
  );
}

function PhoneCase() {
  const [result, setResult] = useState('尚未收到 onGetPhoneNumber');
  return (
    <Case
      title="手机号授权"
      badge="需认证 AppID"
      description="点击后由微信弹出手机号授权；结果只显示 errMsg 和凭据是否存在。"
    >
      <NativeButton
        id="wx-phone"
        label="授权手机号"
        openType="getPhoneNumber"
        onPress={() => setResult(pendingNative('onGetPhoneNumber'))}
        onGetPhoneNumber={({
          nativeEvent,
        }: {
          nativeEvent: { errMsg: string; code?: string; encryptedData?: string };
        }) =>
          setResult(
            `errMsg：${nativeEvent.errMsg}\n手机号 code：${hidden(nativeEvent.code)}\nencryptedData：${hidden(nativeEvent.encryptedData)}`,
          )
        }
      />
      <Result id="wx-phone-result">{result}</Result>
      <Note>
        需要已认证的非个人主体 AppID，游客 AppID 通常返回失败 errMsg。手机号 code 与登录 code
        不是同一种凭据，须由服务端调用手机号接口换取。
      </Note>
    </Case>
  );
}

function ServiceCase() {
  const [result, setResult] = useState('尚未收到 onContact');
  return (
    <Case
      title="客服、意见反馈与转发"
      badge="开放按钮"
      description="三个按钮分别打开客服会话、意见反馈页和转发；只有客服在返回小程序时回调。"
    >
      <View style={styles.row}>
        <NativeButton
          id="wx-contact"
          label="客服"
          openType="contact"
          sessionFrom="rnw-showcase"
          onPress={() => setResult(pendingNative('onContact'))}
          onContact={({ nativeEvent }: { nativeEvent: { path?: string; query?: Record<string, string> } }) =>
            setResult(
              `收到 onContact：path=${nativeEvent.path || '无'}；query=${JSON.stringify(nativeEvent.query ?? {})}`,
            )
          }
        />
        <NativeButton id="wx-feedback" label="意见反馈" openType="feedback" secondary />
        <NativeButton id="wx-share" label="转发" openType="share" secondary />
      </View>
      <Result id="wx-contact-result">{result}</Result>
      <Note>
        客服需在小程序后台开通，从客服会话点击小程序卡片返回才会触发
        onContact。意见反馈与转发没有结果事件；兼容层不注册页面 onShareAppMessage，转发内容与可用性以真机为准。
      </Note>
    </Case>
  );
}

function AuthCase() {
  const [setting, runSetting, setSetting] = useProbe('尚未读取授权状态');
  const [privacy, runPrivacy] = useProbe('尚未读取隐私设置');
  return (
    <Case
      title="授权设置与隐私协议"
      badge="设置页"
      description="读取已请求过的 scope，打开设置页修改后返回查看变化；隐私接口读取是否需要用户同意。"
    >
      <View style={styles.row}>
        <Action
          id="wx-get-setting"
          label="读取授权状态"
          onPress={() =>
            runSetting('正在读取 wx.getSetting', async () => describeAuth((await callWx('getSetting')).authSetting))
          }
        />
        <NativeButton
          id="wx-open-setting"
          label="打开设置页"
          openType="openSetting"
          secondary
          onPress={() => setSetting(pendingNative('onOpenSetting'))}
          onOpenSetting={({ nativeEvent }: { nativeEvent: { authSetting?: unknown } }) =>
            setSetting(`设置页返回：\n${describeAuth(nativeEvent.authSetting)}`)
          }
        />
      </View>
      <Result id="wx-setting-result">{setting}</Result>
      <View style={styles.row}>
        <Action
          id="wx-privacy-read"
          label="读取隐私设置"
          onPress={() =>
            runPrivacy('正在读取 wx.getPrivacySetting', async () => {
              const value = await callWx('getPrivacySetting');
              return `需要用户同意：${value.needAuthorization ? '是' : '否'}\n协议名称：${value.privacyContractName || '未配置'}`;
            })
          }
        />
        <Action
          id="wx-privacy-open"
          label="查看隐私协议"
          secondary
          onPress={() =>
            runPrivacy('正在打开隐私协议', async () => {
              await callWx('openPrivacyContract');
              return '已打开隐私协议页面';
            })
          }
        />
      </View>
      <Result id="wx-privacy-result">{privacy}</Result>
      <Note>
        授权状态只包含请求过的 scope。设置页只能由按钮点击打开。隐私接口需要基础库
        2.32.3+，协议内容来自小程序后台填写的用户隐私保护指引。
      </Note>
    </Case>
  );
}

export function WeappOpenDemos() {
  return (
    <View style={styles.stack}>
      <LoginCase />
      <AvatarCase />
      <PhoneCase />
      <ServiceCase />
      <AuthCase />
    </View>
  );
}

function ClipboardCase() {
  const [text, setText] = useState('react-native-weapp 剪贴板测试');
  const [result, run] = useProbe('尚未读写剪贴板');
  return (
    <Case
      title="Expo Clipboard 纯文本"
      badge="会写剪贴板"
      description="写入后读取，结果应与输入一致；HTML 格式应明确报错，而不是降级为纯文本。"
    >
      <TextInput
        testID="wx-clipboard-input"
        value={text}
        onChangeText={setText}
        placeholder="非敏感测试文本"
        style={styles.field}
      />
      <View style={styles.row}>
        <Action
          id="wx-clipboard-write"
          label="写入"
          onPress={() =>
            run(
              '正在写入剪贴板',
              async () => `setStringAsync 返回 ${await Clipboard.setStringAsync(text)}；微信会提示“内容已复制”`,
            )
          }
        />
        <Action
          id="wx-clipboard-read"
          label="读取"
          secondary
          onPress={() =>
            run('正在读取剪贴板', async () => `读取到：${JSON.stringify(await Clipboard.getStringAsync())}`)
          }
        />
        <Action
          id="wx-clipboard-has"
          label="检查非空"
          secondary
          onPress={() => run('正在检查剪贴板', async () => `hasStringAsync：${await Clipboard.hasStringAsync()}`)}
        />
        <Action
          id="wx-clipboard-html"
          label="写入 HTML（应报错）"
          secondary
          onPress={() =>
            run('正在尝试写入 HTML', async () => {
              await Clipboard.setStringAsync('<b>粗体</b>', { inputFormat: Clipboard.StringFormat.HTML });
              return '意外成功：HTML 不应被接受';
            })
          }
        />
      </View>
      <Result id="wx-clipboard-result">{result}</Result>
      <Note>
        读取剪贴板可能触发微信隐私提示。Web 预览拒绝全部剪贴板操作，不访问浏览器剪贴板。不要写入密码等敏感内容。
      </Note>
    </Case>
  );
}

type LocationObject = Awaited<ReturnType<typeof Location.getCurrentPositionAsync>>;
type PermissionResponse = Awaited<ReturnType<typeof Location.getForegroundPermissionsAsync>>;

function describeLocation(location: LocationObject) {
  const { latitude, longitude, accuracy, speed } = location.coords;
  return `纬度 ${latitude.toFixed(6)}，经度 ${longitude.toFixed(6)}（WGS84）\n水平精度：${accuracy == null ? '未知' : `±${Math.round(accuracy)} 米`}；速度：${speed == null ? '未知' : `${speed.toFixed(1)} 米/秒`}\n收到时间：${new Date(location.timestamp).toLocaleTimeString()}`;
}

const describePermission = (permission: PermissionResponse) =>
  `状态：${permission.status}；granted：${permission.granted}；可再次请求：${permission.canAskAgain}`;

function LocationCase() {
  const [permission, runPermission] = useProbe('尚未读取定位权限');
  const [position, runPosition] = useProbe('尚未定位');
  const [watching, setWatching] = useState(false);
  const [watchResult, setWatchResult] = useState('未开启持续定位');
  const subscription = useRef<{ remove(): void } | null>(null);
  const starting = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      subscription.current?.remove();
      subscription.current = null;
    };
  }, []);

  const startWatch = async () => {
    if (starting.current || subscription.current) return;
    starting.current = true;
    setWatchResult('正在开启持续定位');
    let count = 0;
    try {
      const next = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High },
        (location) => {
          count += 1;
          if (alive.current) setWatchResult(`已收到 ${count} 次更新\n${describeLocation(location)}`);
        },
        (reason) => {
          if (alive.current) setWatchResult(`持续定位出错：${reason}`);
        },
      );
      if (!alive.current) {
        next.remove();
        return;
      }
      subscription.current = next;
      setWatching(true);
      if (count === 0) setWatchResult('已开启，等待第一次位置更新');
    } catch (error) {
      if (alive.current) setWatchResult(`开启失败：${errorText(error)}`);
    } finally {
      starting.current = false;
    }
  };
  const stopWatch = () => {
    subscription.current?.remove();
    subscription.current = null;
    setWatching(false);
    setWatchResult('已停止持续定位');
  };

  return (
    <Case
      title="Expo Location 前台定位"
      badge="权限"
      description="先读取或请求定位权限，再单次定位或开启持续定位；离开本页会自动停止持续定位。"
    >
      <View style={styles.row}>
        <Action
          id="wx-location-permission"
          label="读取权限"
          secondary
          onPress={() =>
            runPermission('正在读取定位权限', async () =>
              describePermission(await Location.getForegroundPermissionsAsync()),
            )
          }
        />
        <Action
          id="wx-location-request"
          label="请求权限"
          onPress={() =>
            runPermission('正在请求定位权限，等待用户选择', async () =>
              describePermission(await Location.requestForegroundPermissionsAsync()),
            )
          }
        />
      </View>
      <Result id="wx-location-permission-result">{permission}</Result>
      <Action
        id="wx-location-current"
        label="单次定位"
        onPress={() =>
          runPosition('正在定位', async () =>
            describeLocation(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })),
          )
        }
      />
      <Result id="wx-location-result">{position}</Result>
      <View style={styles.row}>
        <Action
          id="wx-location-watch"
          label="开启持续定位"
          disabled={watching}
          onPress={() => {
            void startWatch();
          }}
        />
        <Action id="wx-location-stop" label="停止" secondary disabled={!watching} onPress={stopWatch} />
      </View>
      <Result id="wx-location-watch-result">{watchResult}</Result>
      <Note>
        showcase 配置已在 app.json 声明 requiredPrivateInfos 和定位用途说明；正式 AppID
        还需在后台开通接口。开发者工具返回模拟位置。Web 预览拒绝定位。
      </Note>
    </Case>
  );
}

function ScanCase() {
  const [result, run] = useProbe('尚未扫码');
  const scan = (onlyFromCamera: boolean) =>
    run('已打开扫码界面，等待结果', async () => {
      const value = await callWx('scanCode', { onlyFromCamera });
      const content = String(value.result ?? '');
      return `类型：${value.scanType}\n内容：${content.length > 200 ? `${content.slice(0, 200)}…` : content}${value.path ? `\n小程序路径：${value.path}` : ''}`;
    });
  return (
    <Case title="扫码" badge="相机 / 相册" description="打开微信扫码界面，可扫码或从相册选图；取消时显示 fail cancel。">
      <View style={styles.row}>
        <Action id="wx-scan" label="扫码" onPress={() => scan(false)} />
        <Action id="wx-scan-camera" label="仅相机扫码" secondary onPress={() => scan(true)} />
      </View>
      <Result id="wx-scan-result">{result}</Result>
      <Note>扫码内容来自外部，只展示前 200 个字符，不会自动打开链接。</Note>
    </Case>
  );
}

function NetworkCase() {
  const [network, runNetwork] = useProbe('尚未读取网络');
  const [battery, runBattery] = useProbe('尚未读取电量');
  const [screen, runScreen] = useProbe('屏幕常亮：未设置');
  const [change, setChange] = useState('尚未收到网络变化');
  const [keepOn, setKeepOn] = useState(false);
  const keepOnRef = useRef(false);

  useEffect(() => {
    const api = wxApi();
    if (typeof api?.onNetworkStatusChange !== 'function') {
      setChange('wx.onNetworkStatusChange 不可用');
      return;
    }
    const listener = (event: { isConnected: boolean; networkType: string }) =>
      setChange(`收到网络变化：${event.networkType}，${event.isConnected ? '已连接' : '未连接'}`);
    api.onNetworkStatusChange(listener);
    return () => {
      api.offNetworkStatusChange?.(listener);
    };
  }, []);
  // Keeping the screen on outlives this page, so leaving the case restores the default.
  useEffect(
    () => () => {
      if (keepOnRef.current) wxApi()?.setKeepScreenOn?.({ keepScreenOn: false });
    },
    [],
  );

  const toggleKeepOn = () => {
    const next = !keepOn;
    runScreen('正在设置屏幕常亮', async () => {
      await callWx('setKeepScreenOn', { keepScreenOn: next });
      keepOnRef.current = next;
      setKeepOn(next);
      return `屏幕常亮：${next ? '已开启，离开本页自动关闭' : '已关闭'}`;
    });
  };

  return (
    <Case
      title="网络、电量与屏幕常亮"
      badge="系统状态"
      description="读取网络类型与电量；切换飞行模式或 Wi-Fi 时应收到网络变化事件。"
    >
      <View style={styles.row}>
        <Action
          id="wx-network-read"
          label="读取网络"
          onPress={() =>
            runNetwork('正在读取网络', async () => {
              const value = await callWx('getNetworkType');
              return `网络类型：${value.networkType}${value.signalStrength === undefined ? '' : `；信号强度：${value.signalStrength}`}`;
            })
          }
        />
        <Action
          id="wx-battery-read"
          label="读取电量"
          secondary
          onPress={() =>
            runBattery('正在读取电量', async () => {
              const value = await callWx('getBatteryInfo');
              return `电量：${value.level}%；${value.isCharging ? '充电中' : '未充电'}`;
            })
          }
        />
        <Action id="wx-keep-screen" label={keepOn ? '取消屏幕常亮' : '保持屏幕常亮'} secondary onPress={toggleKeepOn} />
      </View>
      <Result id="wx-network-result">{`${network}\n${change}`}</Result>
      <Result id="wx-battery-result">{battery}</Result>
      <Result id="wx-screen-result">{screen}</Result>
      <Note>开发者工具的网络与电量为模拟值；iOS 部分版本不返回信号强度。</Note>
    </Case>
  );
}

export function WeappDeviceDemos() {
  return (
    <View style={styles.stack}>
      <ClipboardCase />
      <LocationCase />
      <ScanCase />
      <NetworkCase />
    </View>
  );
}

const envVersions: Record<string, string> = { develop: '开发版', trial: '体验版', release: '正式版' };
const requirements: [string, string][] = [
  ['chooseMedia 选择图片 / 视频', '2.10.0'],
  ['rn-segment 深层树分段', '2.11.2'],
  ['getAppAuthorizeSetting 系统权限', '2.20.1'],
  ['chooseAvatar 头像 / 新版手机号 code', '2.21.2'],
  ['隐私接口与隐私组合按钮', '2.32.3'],
];

function compareVersion(left: string, right: string) {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] || 0) - (b[index] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function EnvCase() {
  const [, refresh] = useState(0);
  if (!inWeapp()) {
    return (
      <Case
        title="运行环境与基础库"
        badge="快照"
        description="读取小程序版本、基础库、设备与启动场景，并对照兼容层功能的最低基础库。"
      >
        <Result id="wx-env-result">无 wx：Web 预览不提供微信宿主信息</Result>
      </Case>
    );
  }
  const account = readWx('getAccountInfoSync')?.miniProgram;
  const base = readWx('getAppBaseInfo');
  const device = readWx('getDeviceInfo');
  const launch = readWx('getLaunchOptionsSync');
  const enter = readWx('getEnterOptionsSync');
  const sdk: string | undefined = base?.SDKVersion;
  const summary = [
    `小程序：${account ? `${envVersions[account.envVersion] ?? account.envVersion} ${account.version || '（无版本号）'} · ${account.appId}` : 'getAccountInfoSync 不可用'}`,
    `微信 ${base?.version ?? '未知'} · 基础库 ${sdk ?? '未知'} · 语言 ${base?.language ?? '未知'} · 主题 ${base?.theme ?? '未开启深色模式'}`,
    `设备：${device ? `${device.brand} ${device.model} · ${device.system} · ${device.platform}` : 'getDeviceInfo 不可用'}`,
    `冷启动：场景 ${launch?.scene ?? '未知'} · ${launch?.path ?? '未知路径'}`,
    `本次进入：场景 ${enter?.scene ?? '未知'} · ${enter?.path ?? '未知路径'}`,
  ].join('\n');
  const versions = requirements
    .map(([name, minimum]) =>
      sdk ? `${compareVersion(sdk, minimum) >= 0 ? '✓' : '✗'} ${name}（${minimum}+）` : `? ${name}（${minimum}+）`,
    )
    .join('\n');
  return (
    <Case
      title="运行环境与基础库"
      badge="快照"
      description="读取小程序版本、基础库、设备与启动场景，并对照兼容层功能的最低基础库。"
    >
      <Result id="wx-env-result">{summary}</Result>
      <Result id="wx-env-versions">{versions}</Result>
      <Action id="wx-env-refresh" label="重新读取" secondary onPress={() => refresh((value) => value + 1)} />
      <Note>
        getAppBaseInfo 与 getDeviceInfo 需要基础库 2.20.1+。场景值说明进入方式，例如 1001 为发现栏，1011 为扫描二维码。
      </Note>
    </Case>
  );
}

function PageStackCase() {
  const focused = useIsFocused();
  const [, refresh] = useState(0);
  useEffect(() => {
    if (focused) refresh((value) => value + 1);
  }, [focused]);
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : undefined;
  return (
    <Case title="页面栈" badge="上限 10" description="打开详情页再返回，页面栈应先加一层再恢复；微信页面栈最多 10 层。">
      <Result id="wx-stack-result">
        {pages
          ? `当前 ${pages.length} / 10 层\n${pages.map((page, index) => `${index + 1}. ${page.route}`).join('\n')}`
          : 'Web 预览使用 hash 路由，没有小程序页面栈'}
      </Result>
      <View style={styles.row}>
        <Action id="wx-stack-refresh" label="刷新" secondary onPress={() => refresh((value) => value + 1)} />
        <Action
          id="wx-stack-push"
          label="打开详情页"
          onPress={() => router.push({ pathname: '/detail/[id]', params: { id: '42', source: 'showcase' } })}
        />
      </View>
      <Note>Tab 在同一个宿主页面内切换，不增加页面栈。页面栈满 10 层后 router.push 无法继续打开新页面。</Note>
    </Case>
  );
}

function NativeUiCase() {
  const [result, run] = useProbe('尚未调用');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current === null) return;
      clearTimeout(timer.current);
      wxApi()?.hideLoading?.();
    },
    [],
  );
  const loading = () =>
    run('正在显示加载提示', async () => {
      await callWx('showLoading', { title: '加载中', mask: true });
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        wxApi()?.hideLoading?.();
      }, 1500);
      return '已显示带遮罩的加载提示，1.5 秒后自动隐藏';
    });
  const toast = (icon: 'success' | 'error') =>
    run('正在显示 Toast', async () => {
      await callWx('showToast', { title: icon === 'success' ? '操作成功' : '操作失败', icon, duration: 1500 });
      return `已显示 ${icon} 图标 Toast`;
    });
  const modal = () =>
    run('已打开可输入弹窗，等待操作', async () => {
      const value = await callWx('showModal', { title: '可输入弹窗', editable: true, placeholderText: '输入任意文字' });
      return value.confirm ? `点击确认，输入：${JSON.stringify(value.content ?? '')}` : '点击取消';
    });
  return (
    <Case
      title="原生加载、Toast 与输入弹窗"
      badge="原生界面"
      description="直接调用微信原生提示；加载提示应盖住页面并自动消失，输入弹窗应返回输入内容。"
    >
      <View style={styles.row}>
        <Action id="wx-ui-loading" label="加载提示" onPress={loading} />
        <Action id="wx-ui-toast-success" label="成功 Toast" secondary onPress={() => toast('success')} />
        <Action id="wx-ui-toast-error" label="失败 Toast" secondary onPress={() => toast('error')} />
        <Action id="wx-ui-modal" label="输入弹窗" secondary onPress={modal} />
      </View>
      <Result id="wx-ui-result">{result}</Result>
      <Note>失败图标需要基础库 2.14.1+，可输入弹窗需要 2.17.1+。这些是微信专用 API，RN 代码中可以直接调用 wx。</Note>
    </Case>
  );
}

export function WeappHostDemos() {
  return (
    <View style={styles.stack}>
      <EnvCase />
      <PageStackCase />
      <NativeUiCase />
    </View>
  );
}
