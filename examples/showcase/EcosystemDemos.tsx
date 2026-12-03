import { useRef, useState } from 'react';
import { Image, Text, TextInput, View } from 'react-native';
import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';
import * as Font from 'expo-font';
import { Image as ExpoImage } from 'expo-image';
import * as ImageManipulator from 'expo-image-manipulator';
import { Action, Case, Note, Result, styles } from './Kit';

const image = require('../swatch.png');
const hasFileSystem = () => typeof wx !== 'undefined' && typeof wx.getFileSystemManager === 'function';
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function RemoteAssetCase() {
  const [address, setAddress] = useState('');
  const [uri, setUri] = useState('');
  const [status, setStatus] = useState('等待加载');
  const [loading, setLoading] = useState(false);
  const inWeChat = typeof wx !== 'undefined';

  const load = async () => {
    const url = address.trim();
    setUri('');
    if (!/^https:\/\/[^/?#\s]+(?:[/?#][^\s]*)?$/i.test(url)) {
      setStatus('请输入有效的 HTTPS 图片地址');
      return;
    }
    setLoading(true);
    setStatus(inWeChat ? '正在下载' : '正在准备预览');
    try {
      const { localUri } = await Asset.fromURI(url).downloadAsync();
      if (!localUri) throw new Error('未返回资源地址');
      setUri(localUri);
      setStatus('等待图片显示');
    } catch (error) {
      setStatus(`加载失败 · ${errorText(error)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Case title="远程图片下载" description="输入 HTTPS 图片地址并点击加载。下方分别显示资源地址和图片加载结果。">
      <TextInput
        testID="remote-asset-url"
        value={address}
        onChangeText={setAddress}
        placeholder="https://…"
        style={styles.field}
      />
      <Action id="remote-asset-load" label={loading ? '加载中…' : '加载图片'} disabled={loading} onPress={load} />
      <Result id="remote-asset-result">{status}</Result>
      {uri ? (
        <>
          <Result id="remote-asset-uri">{`${inWeChat ? '微信临时路径' : '浏览器图片地址'} · ${uri}`}</Result>
          <ExpoImage
            testID="remote-asset-image"
            source={{ uri }}
            contentFit="contain"
            style={{ width: '100%', height: 140 }}
            onLoad={() => setStatus('图片已加载')}
            onError={() => setStatus('图片显示失败')}
          />
        </>
      ) : null}
      <Note>微信要求配置下载域名，网络资源会保存为临时文件。Web 直接用浏览器加载图片。</Note>
    </Case>
  );
}

export default function EcosystemDemos() {
  const [asset, setAsset] = useState('尚未读取资源');
  const [imageEvent, setImageEvent] = useState('等待图片加载');
  const [fileResult, setFileResult] = useState('尚未创建测试文件');
  const [mediaResult, setMediaResult] = useState('尚未处理图片');
  const [generated, setGenerated] = useState('');
  const [processing, setProcessing] = useState(false);
  const [fonts, setFonts] = useState('尚未读取字体注册状态');
  const file = useRef<any>(null);
  const processingRef = useRef(false);
  const filesystem = hasFileSystem();

  const writeFile = () => {
    try {
      if (!file.current) {
        const candidate = new File(
          Paths.document,
          `rnw-showcase-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`,
        );
        candidate.create({ overwrite: false });
        file.current = candidate;
      }
      file.current.writeSync('react-native-weapp showcase');
      setFileResult(`已写入测试文件 ${file.current.name}；请读取验证。`);
    } catch (error) {
      setFileResult(`写入失败：${errorText(error)}`);
    }
  };
  const readFile = () => {
    if (!file.current) {
      setFileResult('请先创建测试文件');
      return;
    }
    try {
      setFileResult(`读取结果：${file.current.textSync()}`);
    } catch (error) {
      setFileResult(`读取失败：${errorText(error)}`);
    }
  };
  const removeFile = () => {
    if (!file.current) {
      setFileResult('没有本次创建的测试文件');
      return;
    }
    try {
      file.current.delete();
      file.current = null;
      setFileResult('已删除本次创建的测试文件');
    } catch (error) {
      setFileResult(`删除失败：${errorText(error)}`);
    }
  };
  const manipulate = async () => {
    if (processingRef.current || generated) return;
    processingRef.current = true;
    setProcessing(true);
    setMediaResult('正在缩放本地图片，等待结果');
    try {
      const output = await ImageManipulator.manipulateAsync(image, [{ resize: { width: 40, height: 40 } }], {
        format: ImageManipulator.SaveFormat.PNG,
      });
      setGenerated(output.uri);
      setMediaResult(`返回 ${output.width} × ${output.height}；请检查图片并删除生成文件。`);
    } catch (error) {
      setMediaResult(`图片处理失败：${errorText(error)}`);
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  };
  const removeImage = () => {
    if (!generated) return;
    try {
      new File(generated).delete();
      setGenerated('');
      setMediaResult('已删除本次生成的图片');
    } catch (error) {
      setMediaResult(`删除图片失败：${errorText(error)}`);
    }
  };

  return (
    <View style={styles.stack}>
      <Case
        title="Expo Asset 与 Expo Image"
        badge="视觉检查"
        description="预期：本地图片可见并收到 onLoad，Asset.loadAsync 返回已打包资源的本地路径。"
      >
        <View style={styles.row}>
          <ExpoImage
            testID="expo-image"
            source={image}
            contentFit="contain"
            style={{ width: 74, height: 54, backgroundColor: '#e6eef8' }}
            onLoad={() => setImageEvent('已收到 Expo Image onLoad')}
            onError={() => setImageEvent('已收到 Expo Image onError')}
          />
          <Text style={styles.muted}>{imageEvent}</Text>
        </View>
        <Action
          id="expo-asset-load"
          label="读取本地 Asset"
          secondary
          onPress={async () => {
            try {
              const [item] = await Asset.loadAsync(image);
              setAsset(`localUri：${item.localUri || '空'} · downloaded：${String(item.downloaded)}`);
            } catch (error) {
              setAsset(`读取失败：${errorText(error)}`);
            }
          }}
        />
        <Result id="expo-asset-result">{asset}</Result>
        <Note>已打包资源直接可用。微信网络资源下载后得到临时路径，Expo Image 的缓存接口仍是占位实现。</Note>
      </Case>
      <RemoteAssetCase />
      <Case
        title="Expo File System 隔离文件"
        badge="会写文件"
        description="创建随机命名的测试文件，再分别读取和删除；不会清空目录或访问其他文件。"
      >
        <View style={styles.row}>
          <Action id="file-write" label="创建并写入" disabled={!filesystem} onPress={writeFile} />
          <Action id="file-read" label="读取" secondary disabled={!filesystem} onPress={readFile} />
          <Action id="file-remove" label="删除测试文件" secondary disabled={!filesystem} onPress={removeFile} />
        </View>
        <Result id="file-result">{filesystem ? fileResult : 'wx 文件系统不可用；仅微信端可操作'}</Result>
        <Note>未主动删除时测试文件保留在应用私有目录；只删除本次创建的文件，不含敏感数据。</Note>
      </Case>
      <Case
        title="Expo Image Manipulator"
        badge="会写文件"
        description="点击后将本地图片缩放为 40×40；预期返回尺寸并显示输出，再手动删除生成文件。"
      >
        <View style={styles.row}>
          <Action
            id="manipulator-run"
            label={processing ? '正在处理…' : '缩放测试图片'}
            disabled={!filesystem || !!generated || processing}
            onPress={() => {
              void manipulate();
            }}
          />
          <Action id="manipulator-remove" label="删除生成图片" secondary disabled={!generated} onPress={removeImage} />
        </View>
        {generated ? (
          <Image testID="manipulator-output" source={{ uri: generated }} style={{ width: 40, height: 40 }} />
        ) : null}
        <Result id="manipulator-result">{filesystem ? mediaResult : '微信 Canvas / 文件系统不可用'}</Result>
        <Note>会生成一张应用私有文件，未删除时会保留；图片处理、格式和真实像素仍需在真机验证。</Note>
      </Case>
      <Case title="Expo Font 注册状态" badge="能力边界" description="读取已注册字体名称；测试不下载或加载外部字体。">
        <Action
          id="font-read"
          label="读取已注册字体"
          secondary
          onPress={() => setFonts(`已注册：${Font.getLoadedFonts().join('、') || '无'}`)}
        />
        <Result id="font-result">{fonts}</Result>
        <Note>列表记录已成功加载的字体。请使用实际字体文件和真机视觉对照验证显示效果。</Note>
      </Case>
    </View>
  );
}
