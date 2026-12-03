import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { categories, categoryById, tabById } from './catalog';
import { ReviewProvider, ReviewReset, ReviewSummary, colors } from './Kit';

function RuntimeBadge() {
  const runtime = typeof wx === 'undefined' ? 'WEB 预览' : '微信小程序';
  return (
    <View style={page.runtime}>
      <Text testID="showcase-runtime" style={page.runtimeText}>
        {runtime}
      </Text>
    </View>
  );
}

export function AppHeader({ title, subtitle, back }: { title: string; subtitle: string; back?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[page.header, { paddingTop: insets.top + 12 }]}>
      <View style={page.headerRow}>
        {back ? (
          <Pressable
            testID="detail-back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={page.back}
          >
            <Text style={page.backText}>返回</Text>
          </Pressable>
        ) : (
          <View style={page.brandMark}>
            <Text style={page.brandMarkText}>RN</Text>
          </View>
        )}
        <View style={page.heading}>
          <Text testID={back ? 'detail-title' : 'tab-title'} style={page.title}>
            {title}
          </Text>
          <Text style={page.subtitle}>{subtitle}</Text>
        </View>
        <RuntimeBadge />
      </View>
    </View>
  );
}

function CategoryCard({ category }: { category: (typeof categories)[number] }) {
  return (
    <Pressable
      testID={`open-${category.id}`}
      onPress={() => router.push(`/case/${category.id}`)}
      style={({ pressed }) => [page.menuCard, pressed && page.menuPressed]}
    >
      <View style={page.menuContent}>
        <Text style={page.menuTitle}>{category.title}</Text>
        <Text style={page.menuSubtitle}>{category.subtitle}</Text>
      </View>
      <Text style={page.menuArrow}>›</Text>
    </Pressable>
  );
}

export function ShowcaseTab({ tabId }: { tabId: string }) {
  const tab = tabById(tabId);
  return (
    <View style={page.root}>
      <AppHeader title={tab.title} subtitle={tab.subtitle} />
      <ScrollView testID="showcase-scroll" style={page.scroll} contentContainerStyle={page.content}>
        <Text style={page.sectionLabel}>{`${tab.categories.length} 个示例分类`}</Text>
        {tab.categories.map((id) => {
          const category = categoryById(id);
          return category ? <CategoryCard key={category.id} category={category} /> : null;
        })}
        <View style={page.footer}>
          <Text style={page.footerText}>进入示例后逐项操作，对照预期与实际结果；可手动标记正常或异常。</Text>
        </View>
      </ScrollView>
    </View>
  );
}

export function ShowcaseCase({ caseId }: { caseId: string }) {
  const category = categoryById(caseId);
  if (!category) {
    return (
      <View style={page.root}>
        <AppHeader title="未知示例" subtitle="该分类不存在" back />
        <View style={page.empty}>
          <Text style={page.emptyText}>未找到示例分类：{caseId}</Text>
        </View>
      </View>
    );
  }
  const Screen = category.Component;
  return (
    <View style={page.root}>
      <AppHeader title={category.title} subtitle={category.subtitle} back />
      <ScrollView testID="showcase-scroll" style={page.scroll} contentContainerStyle={page.content}>
        <ReviewProvider category={category.id}>
          <View style={page.reviewBar}>
            <ReviewSummary />
            <ReviewReset />
          </View>
          <Screen />
        </ReviewProvider>
        <View style={page.footer}>
          <Text style={page.footerText}>开发者工具模拟器、iOS 和 Android 真机的结果可能不同；请分别验证。</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const page = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: '#fff',
    paddingHorizontal: 18,
    paddingBottom: 13,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: 8,
  },
  brandMarkText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  back: {
    minWidth: 48,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
    borderRadius: 8,
  },
  backText: { color: colors.primary, fontSize: 11, fontWeight: '700' },
  heading: { flex: 1, gap: 2 },
  title: { color: colors.ink, fontSize: 20, fontWeight: '800', lineHeight: 25 },
  subtitle: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  runtime: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: colors.greenLight },
  runtimeText: { fontSize: 10, fontWeight: '700', color: colors.green },
  scroll: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 30,
    gap: 10,
  },
  sectionLabel: { color: colors.muted, fontSize: 11, fontWeight: '600', paddingHorizontal: 2 },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
  },
  menuPressed: { backgroundColor: colors.primaryLight },
  menuContent: { flex: 1, gap: 4 },
  menuTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  menuSubtitle: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  menuArrow: { color: colors.muted, fontSize: 26, lineHeight: 26 },
  reviewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 2,
  },
  footer: { paddingVertical: 8 },
  footerText: { color: '#93a0b1', fontSize: 11, lineHeight: 17, textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyText: { color: colors.muted, fontSize: 13 },
});
