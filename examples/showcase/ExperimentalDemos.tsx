import {
  Text,
  View,
  experimental_LayoutConformance as LayoutConformance,
  unstable_NativeText as NativeText,
  unstable_NativeView as NativeView,
  unstable_VirtualArray,
  unstable_VirtualColumn as VirtualColumn,
  unstable_VirtualRow as VirtualRow,
  unstable_VirtualView as VirtualView,
  unstable_createVirtualCollectionView,
} from 'react-native';
import { Case, Note, colors, styles } from './Kit';

const items = new unstable_VirtualArray(['一', '二', '三']);
const CustomCollection = unstable_createVirtualCollectionView(View);

export default function ExperimentalDemos() {
  return (
    <View style={styles.stack}>
      <Case
        title="布局兼容与原生视图别名"
        badge="实验 API"
        description="预期：下面的原生视图、文字和虚拟视图显示为普通内容。"
      >
        <LayoutConformance mode="strict">
          <NativeView style={styles.sample}>
            <NativeText style={styles.label}>unstable_NativeView / NativeText</NativeText>
            <VirtualView>
              <Text style={styles.muted}>unstable_VirtualView</Text>
            </VirtualView>
          </NativeView>
        </LayoutConformance>
        <Note>这些导出只是普通 View/Text 的兼容形状，不代表原生布局或虚拟视图实现。</Note>
      </Case>
      <Case
        title="VirtualArray、VirtualColumn / Row"
        badge="全量渲染"
        description="预期：竖排与横排各显示三个项目；自定义集合也显示相同项目。"
      >
        <VirtualColumn items={items}>
          {(item: string) => <Text style={{ padding: 4, color: colors.ink }}>{`列 ${item}`}</Text>}
        </VirtualColumn>
        <VirtualRow items={items}>
          {(item: string) => <Text style={{ padding: 6, color: colors.ink }}>{`行 ${item}`}</Text>}
        </VirtualRow>
        <CustomCollection items={items}>
          {(item: string) => <Text style={styles.muted}>{`自定义 ${item}`}</Text>}
        </CustomCollection>
        <Note>当前集合实现全量渲染，不具备 RN 原生虚拟集合的性能或生命周期。</Note>
      </Case>
    </View>
  );
}
