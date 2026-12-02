let warned = false;
export default function DateTimePicker() {
  if (!warned) {
    warned = true;
    console.warn('[react-native-weapp] DateTimePicker is not supported on WeChat yet');
  }
  return null;
}
export const DateTimePickerAndroid = { open() {}, dismiss() {} };
export const AndroidDateInputType = { default: 'default', spinner: 'spinner' };
export const AndroidDisplay = { default: 'default', spinner: 'spinner', calendar: 'calendar', clock: 'clock' };
