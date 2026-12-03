import { useState } from 'react';
import { Image, ImageBackground, Pressable, StyleSheet, Text, View } from 'react-native';
import { Action, Case, Note, Result, colors, styles } from './Kit';

const image = require('../swatch.png');

function Deep({ depth, children }: { depth: number; children: React.ReactNode }): React.ReactNode {
  return depth ? (
    <View>
      <Deep depth={depth - 1}>{children}</Deep>
    </View>
  ) : (
    children
  );
}

export function LayoutDemos() {
  const [wide, setWide] = useState(false);
  const [layout, setLayout] = useState('尚未收到 onLayout');
  const [under, setUnder] = useState(0);
  const [overlay, setOverlay] = useState(0);
  const [deep, setDeep] = useState(0);

  return (
    <View style={styles.stack}>
      <Case
        title="Flexbox 与间距"
        badge="视觉对照"
        description="预期：三个色块横向排列、间距相等，第二行沿末尾对齐；改变屏幕宽度不应重叠。"
      >
        <View style={[styles.sample, { gap: 12 }]}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={[local.block, { backgroundColor: '#7b9df8' }]} />
            <View style={[local.block, { flex: 1, backgroundColor: '#53c2a0' }]} />
            <View style={[local.block, { backgroundColor: '#f1bd6a' }]} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <View style={[local.blockSmall, { backgroundColor: '#ab94e8' }]} />
            <View style={[local.blockSmall, { backgroundColor: '#e9949e' }]} />
          </View>
        </View>
      </Case>
      <Case
        title="边框盒与 onLayout"
        description="预期：蓝框包含边框和内边距；点按钮后回调宽度在 140 与 220 之间切换。"
      >
        <View
          testID="layout-box"
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setLayout(`${Math.round(width)} × ${Math.round(height)}`);
          }}
          style={{
            width: wide ? 220 : 140,
            height: 64,
            padding: 12,
            borderWidth: 4,
            borderColor: '#2362db',
            backgroundColor: '#dceaff',
            justifyContent: 'center',
          }}
        >
          <Text style={styles.label}>边框内宽度</Text>
        </View>
        <Action id="layout-toggle" label="切换宽度" onPress={() => setWide(!wide)} />
        <Result id="layout-result">{`onLayout：${layout}；目标 ${wide ? 220 : 140} × 64`}</Result>
      </Case>
      <Case
        title="圆角、裁剪、阴影与变换"
        badge="设备差异"
        description="预期：圆角卡片裁剪内部色块，左卡有阴影，右卡旋转 8 度；阴影为平台近似效果。"
      >
        <View style={styles.row}>
          <View style={local.shadow}>
            <View style={local.clipped}>
              <View style={{ width: 90, height: 56, backgroundColor: '#83a5ff', transform: [{ rotate: '-10deg' }] }} />
            </View>
          </View>
          <View style={[local.clipped, { backgroundColor: '#b8ecd6', transform: [{ rotate: '8deg' }] }]}>
            <Text style={styles.label}>transform</Text>
          </View>
        </View>
      </Case>
      <Case
        title="pointerEvents 覆盖层"
        description="预期：点左侧蓝色底层按钮计数 +1，点右侧小按钮只增加覆盖层计数。透明区域不应拦截触摸。"
      >
        <View style={local.overlayArea}>
          <Pressable testID="pointer-under" onPress={() => setUnder((value) => value + 1)} style={local.under}>
            <Text style={local.buttonText}>底层按钮</Text>
          </Pressable>
          <View pointerEvents="box-none" style={StyleSheet.absoluteFillObject}>
            <Pressable
              testID="pointer-child"
              onPress={() => setOverlay((value) => value + 1)}
              style={local.overlayChild}
            >
              <Text style={styles.label}>覆盖层子按钮</Text>
            </Pressable>
          </View>
        </View>
        <Result id="pointer-result">{`底层 ${under} 次 · 覆盖层 ${overlay} 次`}</Result>
        <Note>此项需实际点击坐标验证；自动化直接向目标发送事件不能证明穿透。</Note>
      </Case>
      <Case
        title="深层树与分段组件"
        badge="真实点击"
        description="预期：点击 20 层嵌套的按钮后计数增加；用于检查分段后的真实事件绑定。"
      >
        <Deep depth={20}>
          <Action id="deep-action" label="点击深层按钮" onPress={() => setDeep((value) => value + 1)} />
        </Deep>
        <Result id="deep-result">{`深层点击：${deep}`}</Result>
        <Note>微信自动化可能无法定位分段内部节点，请手动点击；模拟器事件注入不等于真实触摸。</Note>
      </Case>
    </View>
  );
}

export function TextImageDemos() {
  const [imageResult, setImageResult] = useState('等待图片加载');
  const [errorResult, setErrorResult] = useState('尚未触发错误测试');
  const [errorAttempt, setErrorAttempt] = useState(0);
  return (
    <View style={styles.stack}>
      <Case
        title="Text、嵌套样式与截断"
        badge="视觉对照"
        description="预期：混排文字的颜色和字重不同；长文本最多两行并出现省略。"
      >
        <Text style={local.typeSample}>
          普通文本 <Text style={{ color: '#2362db', fontWeight: '700' }}>嵌套粗体</Text> 123 中文 Aa
        </Text>
        <Text style={{ fontSize: 18, lineHeight: 25, fontWeight: '700', color: colors.ink }}>
          标题 18 / 25 · 字重 700
        </Text>
        <Text testID="text-truncate" numberOfLines={2} style={{ lineHeight: 21, color: colors.muted }}>
          这是一个两行截断测试。This long text should be clipped after two lines.
          继续添加文字以检查中英文混排和省略行为。
        </Text>
        <Text style={{ color: '#6746c3', letterSpacing: 2, textDecorationLine: 'underline' }}>
          Letter spacing / 下划线
        </Text>
      </Case>
      <Case
        title="Image 本地资源与缩放"
        description="预期：同一资源分别以 cover、contain、stretch、center 显示；图片事件显示加载或失败。"
      >
        <View style={styles.row}>
          {(['cover', 'contain', 'stretch', 'center'] as const).map((mode) => (
            <View key={mode} style={{ gap: 4, alignItems: 'center' }}>
              <Image
                source={image}
                resizeMode={mode}
                style={local.image}
                onLoad={() => setImageResult('已收到 onLoad')}
                onError={() => setImageResult('已收到 onError')}
              />
              <Text style={styles.muted}>{mode}</Text>
            </View>
          ))}
        </View>
        <Result id="image-result">{imageResult}</Result>
        <Note>repeat 和 tintColor 当前没有等价实现；远程图还受网络和域名配置影响。</Note>
      </Case>
      <Case
        title="ImageBackground 与失败回调"
        description="预期：背景图可见且文字位于其上；点击后加载不存在的本地文件，显示 onError。"
      >
        <ImageBackground source={image} style={local.background}>
          <Text style={{ color: colors.ink, fontWeight: '700' }}>ImageBackground 内容</Text>
        </ImageBackground>
        <Action
          id="image-error-trigger"
          label="测试图片失败回调"
          secondary
          onPress={() => {
            setErrorResult('等待错误回调');
            setErrorAttempt((value) => value + 1);
          }}
        />
        {errorAttempt ? (
          <Image
            key={errorAttempt}
            testID="image-error"
            source={{ uri: '/assets/showcase-missing.png' }}
            style={{ width: 1, height: 1 }}
            onError={() => setErrorResult('已收到预期的 onError')}
          />
        ) : null}
        <Result id="image-error-result">{errorResult}</Result>
      </Case>
    </View>
  );
}

const local = StyleSheet.create({
  block: { width: 42, height: 42, borderRadius: 7 },
  blockSmall: { width: 50, height: 25, borderRadius: 5 },
  shadow: {
    borderRadius: 12,
    shadowColor: '#1b3153',
    shadowOpacity: 0.24,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
  },
  clipped: {
    width: 100,
    height: 58,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#dceaff',
  },
  overlayArea: { height: 80, position: 'relative', backgroundColor: '#f2f6fc', borderRadius: 8, overflow: 'hidden' },
  under: { width: '65%', height: 80, justifyContent: 'center', alignItems: 'center', backgroundColor: '#2362db' },
  overlayChild: { position: 'absolute', right: 8, top: 18, padding: 10, backgroundColor: '#ffdea2', borderRadius: 7 },
  buttonText: { color: '#fff', fontWeight: '700' },
  typeSample: { color: colors.ink, fontSize: 15, lineHeight: 22 },
  image: { width: 60, height: 42, backgroundColor: '#f1f4f8', borderRadius: 5 },
  background: { height: 64, justifyContent: 'center', padding: 12, overflow: 'hidden', borderRadius: 8 },
});
