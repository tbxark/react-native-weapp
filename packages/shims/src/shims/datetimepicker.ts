import { createElement } from 'react';
import { toMiniStyle } from '@react-native-weapp/components/components/styles';

const twoDigits = (value: any) => String(value).padStart(2, '0');

function formatValue(date: any, mode: any) {
  if (mode === 'time') return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
  return `${String(date.getFullYear()).padStart(4, '0')}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

function dateBound(value: any) {
  const timestamp = value?.getTime?.();
  return Number.isFinite(timestamp) ? formatValue(new Date(timestamp), 'date') : undefined;
}

function selectedDate(value: any, timestamp: any, mode: any) {
  if (typeof value !== 'string') return;
  const parts = (mode === 'date' ? /^(\d{4})-(\d{2})-(\d{2})$/ : /^(\d{2}):(\d{2})$/).exec(value);
  if (!parts) return;
  const next = new Date(timestamp);
  if (mode === 'date') next.setFullYear(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  else next.setHours(Number(parts[1]), Number(parts[2]), 0, 0);
  // The Date setters normalize out-of-range fields. A picker selection must
  // round-trip to the same wall-clock fields, including around DST changes.
  if (formatValue(next, mode) === value) return next;
}

function eventDetail(date: any) {
  return { timestamp: date.getTime(), utcOffset: -date.getTimezoneOffset() || 0 };
}

export default function DateTimePicker({
  value,
  mode = 'date',
  minimumDate,
  maximumDate,
  disabled,
  style,
  testID,
  onChange,
  onValueChange,
  onDismiss,
}: any = {}) {
  const timestamp = value?.getTime?.();
  if (!Number.isFinite(timestamp) || (mode !== 'date' && mode !== 'time')) return null;
  const date = new Date(timestamp);
  const start = mode === 'date' ? dateBound(minimumDate) : undefined;
  const end = mode === 'date' ? dateBound(maximumDate) : undefined;
  return createElement('picker', {
    style: toMiniStyle(style),
    testID,
    attributes: { mode, value: formatValue(date, mode), start, end, disabled: Boolean(disabled) },
    events: disabled
      ? undefined
      : {
          change(event: any) {
            const raw = event.detail?.value;
            const next = selectedDate(raw, timestamp, mode);
            if (!next || (start && raw < start) || (end && raw > end)) return;
            const nativeEvent = eventDetail(next);
            if (onValueChange) onValueChange({ nativeEvent }, next);
            else onChange?.({ type: 'set', nativeEvent }, next);
          },
          cancel() {
            if (onDismiss) onDismiss();
            else onChange?.({ type: 'dismissed', nativeEvent: eventDetail(date) }, date);
          },
        },
  });
}
export const DateTimePickerAndroid = { open() {}, dismiss() {} };
export const AndroidDateInputType = { default: 'default', spinner: 'spinner' };
export const AndroidDisplay = { default: 'default', spinner: 'spinner', calendar: 'calendar', clock: 'clock' };
