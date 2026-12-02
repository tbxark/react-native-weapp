import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import ApiDemos from './ApiDemos';
import ExperimentalDemos from './ExperimentalDemos';
import ListDemos from './ListDemos';
import { InputDemos, TouchDemos } from './InteractionDemos';
import { LayoutDemos, TextImageDemos } from './LayoutDemos';
import { AnimationDemos, OverlayDemos, RouteDemos } from './PlatformDemos';
import { ReviewContext, colors } from './Kit';

const store = ((globalThis as any).__rnWeappShowcaseState ??= { active: 'layout', marks: {} as Record<string, 'ok' | 'issue'> });

const categories = [
  { id: 'layout', title: '布局', subtitle: 'Flex、测量、覆盖层、深层树', Component: LayoutDemos },
  { id: 'visual', title: '文字与图片', subtitle: '文字、截断、图片与缩放', Component: TextImageDemos },
  { id: 'touch', title: '触摸', subtitle: '点击、长按、嵌套与触摸反馈', Component: TouchDemos },
  { id: 'input', title: '输入', subtitle: '输入框、开关、按钮与键盘', Component: InputDemos },
  { id: 'list', title: '列表', subtitle: '滚动、虚拟列表与分组', Component: ListDemos },
  { id: 'overlay', title: '弹层', subtitle: 'Modal、抽屉、刷新与状态栏', Component: OverlayDemos },
  { id: 'animation', title: '动画', subtitle: 'Animated、加载与进度条', Component: AnimationDemos },
  { id: 'api', title: '设备与生态', subtitle: '设备信息、系统 API、Expo 适配', Component: ApiDemos },
  { id: 'route', title: '路由', subtitle: '动态路由、参数与返回', Component: RouteDemos },
  { id: 'experimental', title: '实验组件', subtitle: '布局兼容与虚拟组件别名', Component: ExperimentalDemos },
];

export default function Showcase() {
  const [active, setActiveState] = useState(store.active);
  const [reset, setReset] = useState(0);
  const [marks, setMarksState] = useState<Record<string, 'ok' | 'issue'>>(store.marks);
  const category = categories.find((item) => item.id === active) ?? categories[0];
  const Screen = category.Component;
  const runtime = typeof wx === 'undefined' ? 'WEB 预览' : '微信小程序';
  const ok = Object.values(marks).filter((value) => value === 'ok').length;
  const issues = Object.values(marks).filter((value) => value === 'issue').length;
  const setActive = (next: string) => {
    store.active = next;
    setActiveState(next);
  };
  const setMarks = (next: Record<string, 'ok' | 'issue'>) => {
    store.marks = next;
    setMarksState(next);
  };
  const resetSection = () => {
    setReset((value) => value + 1);
    setMarks(Object.fromEntries(Object.entries(marks).filter(([key]) => !key.startsWith(`${active}:`))));
  };
  return <View style={page.root}>
    <View style={page.header}>
      <View style={page.brandRow}><View style={page.brandMark}><Text style={page.brandMarkText}>RN</Text></View><Text style={page.eyebrow}>REACT NATIVE WEAPP</Text><View style={page.runtime}><Text testID="showcase-runtime" style={page.runtimeText}>{runtime}</Text></View></View>
      <Text style={page.title}>组件功能检查</Text>
      <Text style={page.intro}>逐项操作，对照预期与实际结果。每项可手动标记，结果仅保留在当前会话。</Text>
      <Text testID="review-summary" style={page.reviewSummary}>{`手动标记 · 正常 ${ok} · 异常 ${issues}`}</Text>
      <View style={page.tabs}>{categories.map((item) => <Pressable key={item.id} testID={`tab-${item.id}`} onPress={() => setActive(item.id)} style={[page.tab, active === item.id && page.activeTab]}><Text style={[page.tabText, active === item.id && page.activeTabText]}>{`${item.title}${Object.entries(marks).some(([key, value]) => key.startsWith(`${item.id}:`) && value === 'issue') ? ' !' : ''}`}</Text></Pressable>)}</View>
    </View>
    <ScrollView key={active} testID="showcase-scroll" style={page.scroll} contentContainerStyle={page.content}>
      <View style={page.sectionHeading}><View style={{ flex: 1 }}><Text testID="showcase-section" style={page.sectionTitle}>{category.title}</Text><Text style={page.sectionCaption}>{category.subtitle}</Text></View><Pressable testID="reset-section" onPress={resetSection} style={page.reset}><Text style={page.resetText}>重置本页</Text></Pressable></View>
      <ReviewContext.Provider value={{ category: active, marks, setMark: (key, status) => setMarks({ ...marks, [key]: status }) }}><Screen key={`${active}:${reset}`} /></ReviewContext.Provider>
      <View style={page.footer}><Text style={page.footerText}>开发者工具模拟器、iOS 和 Android 真机的结果可能不同；请分别验证。</Text></View>
    </ScrollView>
  </View>;
}

const page = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { backgroundColor: '#fff', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 8 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 27, height: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 7 },
  brandMarkText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  eyebrow: { color: '#54647a', fontSize: 10, fontWeight: '700', letterSpacing: 1, flex: 1 },
  runtime: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: colors.greenLight },
  runtimeText: { fontSize: 10, fontWeight: '700', color: colors.green },
  title: { color: colors.ink, fontSize: 23, fontWeight: '800', lineHeight: 29 },
  intro: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  reviewSummary: { color: colors.green, fontSize: 11, fontWeight: '700' },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 3 },
  tab: { paddingHorizontal: 10, paddingVertical: 7, backgroundColor: '#f1f4f8', borderRadius: 7 },
  activeTab: { backgroundColor: colors.primary },
  tabText: { color: '#53647a', fontSize: 12, fontWeight: '600' },
  activeTabText: { color: '#fff' },
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40, gap: 12 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 2 },
  sectionTitle: { color: colors.ink, fontSize: 19, fontWeight: '800' },
  sectionCaption: { color: colors.muted, fontSize: 12, marginTop: 4 },
  reset: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 7, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fff' },
  resetText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  footer: { paddingVertical: 10 },
  footerText: { color: '#93a0b1', fontSize: 11, lineHeight: 17, textAlign: 'center' },
});
