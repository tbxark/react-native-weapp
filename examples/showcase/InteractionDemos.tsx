import { useRef, useState } from 'react';
import {
  Button,
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableHighlight,
  TouchableNativeFeedback,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Action, Case, Note, Result, colors, styles } from './Kit';

export function TouchDemos() {
  const [press, setPress] = useState(0);
  const [long, setLong] = useState(0);
  const [phase, setPhase] = useState('等待触摸');
  const [inner, setInner] = useState(0);
  const [outer, setOuter] = useState(0);
  const [touchable, setTouchable] = useState('等待操作');
  return (
    <View style={styles.stack}>
      <Case
        title="Pressable 点击、长按与反馈"
        description="预期：短按增加点击；长按约 500ms 增加长按、不增加点击；按下和释放状态应变化。"
      >
        <Pressable
          testID="touch-press"
          onPress={() => setPress((value) => value + 1)}
          onLongPress={() => setLong((value) => value + 1)}
          onPressIn={() => setPhase('onPressIn')}
          onPressOut={() => setPhase('onPressOut')}
          style={({ pressed }) => [local.press, pressed && { backgroundColor: '#82a6fc' }]}
        >
          <Text style={local.pressText}>短按 / 长按此区域</Text>
        </Pressable>
        <Result id="touch-result">{`点击 ${press} · 长按 ${long} · ${phase}`}</Result>
        <View style={styles.row}>
          <Action
            id="touch-reset"
            label="重置"
            secondary
            onPress={() => {
              setPress(0);
              setLong(0);
              setPhase('等待触摸');
            }}
          />
          <Action id="touch-disabled" label="禁用按钮" disabled onPress={() => setPhase('错误：禁用按钮触发')} />
        </View>
      </Case>
      <Case title="嵌套 Pressable" description="预期：点击内层只增加 inner；点击外层空白区域只增加 outer。">
        <Pressable testID="touch-outer" onPress={() => setOuter((value) => value + 1)} style={local.outer}>
          <Text style={styles.label}>外层空白区域</Text>
          <Pressable testID="touch-inner" onPress={() => setInner((value) => value + 1)} style={local.inner}>
            <Text style={styles.label}>内层按钮</Text>
          </Pressable>
        </Pressable>
        <Result id="nested-result">{`inner ${inner} · outer ${outer}`}</Result>
        <Note>移动越界取消、滚动竞争、hitSlop 和完整 responder 语义仍需真机验证。</Note>
      </Case>
      <Case
        title="Touchable 四种反馈"
        description="预期：点击每种组件显示对应名称；Opacity、Highlight 和 NativeFeedback 的视觉反馈不完全相同。"
      >
        <TouchableOpacity
          testID="touch-opacity"
          onPress={() => setTouchable('TouchableOpacity')}
          style={local.touchable}
        >
          <Text style={styles.label}>TouchableOpacity</Text>
        </TouchableOpacity>
        <TouchableHighlight
          testID="touch-highlight"
          onPress={() => setTouchable('TouchableHighlight')}
          underlayColor="#cde0ff"
          style={local.touchable}
        >
          <Text style={styles.label}>TouchableHighlight</Text>
        </TouchableHighlight>
        <TouchableNativeFeedback
          testID="touch-native"
          onPress={() => setTouchable('TouchableNativeFeedback')}
          background={TouchableNativeFeedback.Ripple('#cde0ff')}
        >
          <View style={local.touchable}>
            <Text style={styles.label}>TouchableNativeFeedback</Text>
          </View>
        </TouchableNativeFeedback>
        <TouchableWithoutFeedback testID="touch-without" onPress={() => setTouchable('TouchableWithoutFeedback')}>
          <View style={local.touchable}>
            <Text style={styles.label}>TouchableWithoutFeedback</Text>
          </View>
        </TouchableWithoutFeedback>
        <Result id="touchable-result">{touchable}</Result>
        <Note>NativeFeedback 使用背景高亮近似，不是 Android 原生水波纹。</Note>
      </Case>
    </View>
  );
}

export function InputDemos() {
  const [value, setValue] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [multiline, setMultiline] = useState('');
  const [inputEvent, setInputEvent] = useState('等待输入');
  const input = useRef<any>(null);
  return (
    <View style={styles.stack}>
      <Case
        title="受控 TextInput / 焦点 / 提交"
        description="预期：输入内容与下方结果同步；聚焦、失焦、键盘确认和清空分别显示事件。请尝试中文输入法。"
      >
        <TextInput
          ref={input}
          testID="input-controlled"
          value={value}
          editable={enabled}
          onChangeText={(text) => {
            setValue(text);
            setInputEvent('onChangeText');
          }}
          onFocus={() => setInputEvent('onFocus')}
          onBlur={() => setInputEvent('onBlur')}
          onSubmitEditing={() => setInputEvent('onSubmitEditing')}
          returnKeyType="done"
          placeholder="输入文字或中文"
          style={local.input}
        />
        <Result id="input-result">{`当前值：${value || '（空）'} · ${inputEvent}`}</Result>
        <View style={styles.row}>
          <Action id="input-focus" label="聚焦" secondary onPress={() => input.current?.focus()} />
          <Action
            id="input-blur"
            label="收起键盘"
            secondary
            onPress={() => {
              input.current?.blur();
              Keyboard.dismiss();
            }}
          />
          <Action
            id="input-clear"
            label="清空"
            secondary
            onPress={() => {
              setValue('');
              setInputEvent('已清空');
            }}
          />
          <Action
            id="input-editable"
            label={enabled ? '设为只读' : '恢复编辑'}
            secondary
            onPress={() => setEnabled(!enabled)}
          />
        </View>
      </Case>
      <Case
        title="非受控、多行与数字键盘"
        description="预期：非受控输入有初始值；多行内容同步显示；数字框应打开数字键盘。"
      >
        <TextInput
          testID="input-uncontrolled"
          defaultValue="初始值"
          onChangeText={(text) => setInputEvent(`非受控：${text}`)}
          style={local.input}
        />
        <TextInput
          testID="input-multiline"
          multiline
          value={multiline}
          onChangeText={setMultiline}
          placeholder="多行输入"
          style={[local.input, { minHeight: 78 }]}
        />
        <TextInput testID="input-numeric" keyboardType="number-pad" placeholder="数字键盘" style={local.input} />
        <Result id="multiline-result">{`多行：${multiline || '（空）'} · ${inputEvent}`}</Result>
        <InputAccessoryView nativeID="showcase-accessory">
          <Text style={styles.muted}>InputAccessoryView：显示为页内内容</Text>
        </InputAccessoryView>
        <Note>输入法候选、光标/选择区和键盘避让需要在 iOS、Android 真机分别确认。</Note>
      </Case>
      <Case
        title="Switch 与原生 Button"
        description="预期：开关切换后显示 on/off；禁用开关不能变化；按钮每次点击计数增加。"
      >
        <View style={styles.row}>
          <Switch testID="input-switch" value={enabled} onValueChange={setEnabled} />
          <Text testID="switch-result" style={styles.label}>
            {enabled ? 'on' : 'off'}
          </Text>
          <Switch testID="input-disabled-switch" value disabled />
        </View>
        <NativeButton />
      </Case>
      <DateTimeCase />
      <Case
        title="KeyboardAvoidingView"
        badge="需真机"
        description="预期：弹出键盘时内容不被遮挡；在微信中只支持键盘高度事件近似。"
      >
        <KeyboardAvoidingView behavior="padding">
          <TextInput testID="keyboard-input" placeholder="测试键盘避让" style={local.input} />
        </KeyboardAvoidingView>
      </Case>
    </View>
  );
}

const initialAppointment = new Date(2026, 0, 15, 9, 30);
const firstBookingDate = new Date(2026, 0, 1);
const lastBookingDate = new Date(2026, 11, 31);
const twoDigits = (value: number) => String(value).padStart(2, '0');

function DateTimeCase() {
  const [appointment, setAppointment] = useState(initialAppointment);
  const [disabled, setDisabled] = useState(false);
  const [event, setEvent] = useState('等待选择');
  const date = `${appointment.getFullYear()}-${twoDigits(appointment.getMonth() + 1)}-${twoDigits(appointment.getDate())}`;
  const time = `${twoDigits(appointment.getHours())}:${twoDigits(appointment.getMinutes())}`;
  const choose = (kind: string, next: Date) => {
    setAppointment(next);
    setEvent(`已选择${kind}`);
  };
  return (
    <Case title="预约日期与时间" description="修改日期会保留时间，修改时间会保留日期。可选日期为 2026 年。">
      <Text style={styles.label}>预约日期</Text>
      <DateTimePicker
        testID="appointment-date"
        value={appointment}
        mode="date"
        style={styles.field}
        disabled={disabled}
        minimumDate={firstBookingDate}
        maximumDate={lastBookingDate}
        onValueChange={(_, next) => choose('日期', next)}
        onDismiss={() => setEvent('已取消日期选择')}
      />
      <Text style={styles.label}>预约时间</Text>
      <DateTimePicker
        testID="appointment-time"
        value={appointment}
        mode="time"
        style={styles.field}
        disabled={disabled}
        onValueChange={(_, next) => choose('时间', next)}
        onDismiss={() => setEvent('已取消时间选择')}
      />
      <View style={styles.row}>
        <Switch testID="appointment-lock" value={disabled} onValueChange={setDisabled} />
        <Text style={styles.label}>锁定选择</Text>
        <Action
          id="appointment-reset"
          label="重置"
          secondary
          onPress={() => {
            setAppointment(initialAppointment);
            setDisabled(false);
            setEvent('已重置');
          }}
        />
      </View>
      <Result id="appointment-result">{`${date} ${time} · ${event}`}</Result>
      <Note>微信端可查看取消回调。Web 预览使用浏览器的日期和时间输入框，只报告选值。</Note>
    </Case>
  );
}

function NativeButton() {
  const [count, setCount] = useState(0);
  return (
    <View style={styles.stack}>
      <Button testID="input-native-button" title="点击原生 Button" onPress={() => setCount((value) => value + 1)} />
      <Result id="button-result">{`按钮点击：${count}`}</Result>
    </View>
  );
}

const local = StyleSheet.create({
  press: { minHeight: 58, borderRadius: 9, backgroundColor: '#2362db', alignItems: 'center', justifyContent: 'center' },
  pressText: { color: '#fff', fontWeight: '700' },
  outer: { padding: 16, borderRadius: 9, backgroundColor: '#deebff', gap: 12 },
  inner: { padding: 14, borderRadius: 8, backgroundColor: '#b5e5d0' },
  touchable: { padding: 12, backgroundColor: '#f0f5fd', borderRadius: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#cbd6e4',
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minHeight: 42,
    fontSize: 14,
    color: colors.ink,
  },
});
