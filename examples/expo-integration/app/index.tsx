import { useState } from 'react';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import { router } from 'expo-router';
import { Platform, ScrollView, Text } from 'react-native';
import { Action, Section, styles } from '../components';

// The weapp web preview also uses the weapp Platform shim, but has no wx API.
const fileSystemAvailable =
  (Platform.OS as string) !== 'web' && ((Platform.OS as string) !== 'weapp' || typeof wx !== 'undefined');

export default function Home() {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fileResult, setFileResult] = useState(
    fileSystemAvailable ? '点击后写入、读取并删除一个临时示例文件。' : 'Web 不支持 expo-file-system/legacy 文件操作。',
  );

  async function tryFileSystem() {
    if (!fileSystemAvailable) {
      setFileResult('Web 不支持 expo-file-system/legacy 文件操作。');
      return;
    }
    setBusy(true);
    let uri: any;
    let created = false;
    try {
      if (!FileSystem.documentDirectory) throw new Error('没有可用的应用文档目录');
      uri = `${FileSystem.documentDirectory}expo-integration-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`;
      if ((await FileSystem.getInfoAsync(uri)).exists) throw new Error('示例文件已存在，未覆盖');
      const message = `Hello from Expo Integration (count: ${count})`;
      await FileSystem.writeAsStringAsync(uri, message);
      created = true;
      const contents = await FileSystem.readAsStringAsync(uri);
      await FileSystem.deleteAsync(uri);
      created = false;
      setFileResult(`读取成功：${contents}\n示例文件已删除。`);
    } catch (error) {
      let cleanupError = '';
      if (created) {
        try {
          await FileSystem.deleteAsync(uri);
        } catch (cleanup) {
          cleanupError = `；清理失败：${String(cleanup)}`;
        }
      }
      setFileResult(`文件操作失败：${String(error)}${cleanupError}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Expo Integration</Text>
      <Section title="计数与路由">
        <Text testID="count" style={styles.text}>{`计数：${count}`}</Text>
        <Action testID="increment" label="计数 +1" onPress={() => setCount((value) => value + 1)} />
        <Action
          testID="detail"
          label="进入详情"
          onPress={() => router.push({ pathname: '/detail/[id]', params: { id: '42', count: String(count) } })}
        />
      </Section>
      <Section title="Constants.expoConfig">
        <Text testID="expo-config" selectable style={styles.result}>
          {JSON.stringify(Constants.expoConfig, null, 2) ?? 'null'}
        </Text>
      </Section>
      <Section title="expo-file-system/legacy">
        <Text testID="file-result" style={styles.text}>
          {fileResult}
        </Text>
        <Action
          testID="file-action"
          label={busy ? '处理中…' : '运行文件操作'}
          disabled={busy}
          onPress={tryFileSystem}
        />
      </Section>
    </ScrollView>
  );
}
