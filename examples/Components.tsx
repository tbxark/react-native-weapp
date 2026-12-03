import { useRef, useState, type ElementRef } from 'react';
import {
  ActivityIndicator,
  Button,
  DrawerLayoutAndroid,
  FlatList,
  Image,
  ImageBackground,
  InputAccessoryView,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ProgressBarAndroid,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  SectionList,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableHighlight,
  TouchableNativeFeedback,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  VirtualizedList,
  VirtualizedSectionList,
  experimental_LayoutConformance as LayoutConformance,
  unstable_NativeText as NativeText,
  unstable_NativeView as NativeView,
  unstable_VirtualView as VirtualView,
  unstable_VirtualArray,
  unstable_VirtualColumn as VirtualColumn,
  unstable_VirtualRow as VirtualRow,
} from 'react-native';

const swatch = require('./swatch.png');
const products = ['燕麦拿铁', '手冲咖啡'];
const sections = [{ title: '饮品', data: products }];
const collection = new unstable_VirtualArray(products);

export default function Components() {
  const [search, setSearch] = useState('');
  const [available, setAvailable] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [modal, setModal] = useState(false);
  const [action, setAction] = useState('等待操作');
  const drawer = useRef<ElementRef<typeof DrawerLayoutAndroid>>(null);
  const matches = products.filter((product) => product.includes(search));
  const renderProduct = ({ item }: { item: string }) => <Text>{item}</Text>;
  const refresh = () => {
    setRefreshing(true);
    setAction('已刷新');
    setTimeout(() => setRefreshing(false), 350);
  };

  return (
    <SafeAreaView style={styles.page}>
      <StatusBar barStyle="dark-content" backgroundColor="#f5f2ea" />
      <DrawerLayoutAndroid
        ref={drawer}
        drawerWidth={250}
        renderNavigationView={() => (
          <View style={styles.card}>
            <Text>菜单</Text>
            <Button testID="close-drawer" title="关闭菜单" onPress={() => drawer.current?.closeDrawer()} />
          </View>
        )}
      >
        <KeyboardAvoidingView style={styles.page}>
          <ScrollView
            testID="component-scroll"
            style={styles.page}
            contentContainerStyle={styles.content}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          >
            <Text style={styles.title}>React Native 核心组件</Text>
            <View style={styles.card}>
              <Text style={styles.heading}>图片与表单</Text>
              <Image testID="local-image" source={swatch} resizeMode="contain" style={styles.image} />
              <ImageBackground source={swatch} style={styles.banner}>
                <Text>ImageBackground</Text>
              </ImageBackground>
              <TextInput
                testID="search-input"
                style={styles.input}
                value={search}
                onChangeText={setSearch}
                placeholder="搜索饮品"
                returnKeyType="search"
              />
              <TextInput testID="multiline-input" style={styles.input} multiline placeholder="填写备注" />
              <Switch testID="availability" value={available} onValueChange={setAvailable} />
              <Text testID="availability-label">{available ? '营业中' : '已打烊'}</Text>
              <InputAccessoryView nativeID="actions">
                <Text>快捷操作</Text>
              </InputAccessoryView>
            </View>
            <View style={styles.card}>
              <Text style={styles.heading}>列表</Text>
              <FlatList
                testID="products"
                style={styles.list}
                data={matches}
                renderItem={renderProduct}
                ListEmptyComponent={<Text>没有匹配的饮品</Text>}
              />
              <SectionList
                style={styles.list}
                sections={sections}
                renderItem={renderProduct}
                renderSectionHeader={({ section }) => <Text>{section.title}</Text>}
              />
              <VirtualizedList
                style={styles.list}
                data={products}
                getItem={(items, index) => items[index]}
                getItemCount={(items) => items.length}
                renderItem={renderProduct}
              />
              <VirtualizedSectionList style={styles.list} sections={sections} renderItem={renderProduct} />
            </View>
            <View style={styles.card}>
              <Text style={styles.heading}>按压与反馈</Text>
              <Text testID="action-label">{action}</Text>
              <Pressable testID="pressable" onPress={() => setAction('已点击')} onLongPress={() => setAction('已长按')}>
                {({ pressed }) => <Text>{pressed ? '按下中' : '按压'}</Text>}
              </Pressable>
              <TouchableOpacity onPress={() => setAction('Opacity')}>
                <Text>透明度反馈</Text>
              </TouchableOpacity>
              <TouchableHighlight onPress={() => setAction('Highlight')}>
                <Text>高亮反馈</Text>
              </TouchableHighlight>
              <TouchableNativeFeedback
                background={TouchableNativeFeedback.Ripple('#ede4cd')}
                onPress={() => setAction('NativeFeedback')}
              >
                <Text>平台触摸反馈</Text>
              </TouchableNativeFeedback>
              <TouchableWithoutFeedback onPress={() => setAction('WithoutFeedback')}>
                <Text>无视觉反馈</Text>
              </TouchableWithoutFeedback>
              <ActivityIndicator />
              <ProgressBarAndroid indeterminate={false} progress={0.65} />
              <Button testID="open-modal" title="打开弹层" onPress={() => setModal(true)} />
              <Button testID="open-drawer" title="打开菜单" onPress={() => drawer.current?.openDrawer()} />
            </View>
            <View style={styles.card}>
              <Text style={styles.heading}>实验组件</Text>
              <LayoutConformance mode="strict">
                <Text>布局内容</Text>
              </LayoutConformance>
              <NativeView>
                <NativeText>原生视图与文本</NativeText>
              </NativeView>
              <VirtualView>
                <Text>VirtualView</Text>
              </VirtualView>
              <VirtualColumn items={collection}>{(item) => <Text>{item}</Text>}</VirtualColumn>
              <VirtualRow items={collection}>{(item) => <Text>{item} </Text>}</VirtualRow>
            </View>
          </ScrollView>
          <Modal visible={modal} transparent onRequestClose={() => setModal(false)}>
            <View style={styles.dialog}>
              <Text>弹层内容</Text>
              <Button testID="close-modal" title="关闭" onPress={() => setModal(false)} />
            </View>
          </Modal>
        </KeyboardAvoidingView>
      </DrawerLayoutAndroid>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { height: '100%', width: '100%', backgroundColor: '#f5f2ea' },
  content: { padding: 16, gap: 12 },
  card: { backgroundColor: '#fff', padding: 16, borderRadius: 12, gap: 10 },
  title: { fontSize: 24, fontWeight: '700' },
  heading: { fontSize: 17, fontWeight: '600' },
  image: { width: 48, height: 48 },
  banner: { padding: 12, minHeight: 44, overflow: 'hidden', borderRadius: 8 },
  input: { borderWidth: 1, borderColor: '#c9ccb9', padding: 10, minHeight: 40, borderRadius: 8 },
  list: { height: 70 },
  dialog: { margin: 24, marginTop: 120, padding: 20, gap: 12, backgroundColor: '#fff', borderRadius: 12 },
});
