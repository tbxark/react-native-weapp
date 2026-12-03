export const ImpactFeedbackStyle = { Light: 'light', Medium: 'medium', Heavy: 'heavy', Soft: 'soft', Rigid: 'rigid' };
export const NotificationFeedbackType = { Success: 'success', Warning: 'warning', Error: 'error' };
export const AndroidHaptics = {
  ClockTick: 'clock-tick',
  Confirm: 'confirm',
  ContextClick: 'context-click',
  DragStart: 'drag-start',
  GestureEnd: 'gesture-end',
  GestureStart: 'gesture-start',
  KeyboardPress: 'keyboard-press',
  KeyboardRelease: 'keyboard-release',
  LongPress: 'long-press',
  NoHaptics: 'no-haptics',
  Reject: 'reject',
  SegmentFrequentTick: 'segment-frequent-tick',
  SegmentTick: 'segment-tick',
  TextHandleMove: 'text-handle-move',
  ToggleOff: 'toggle-off',
  ToggleOn: 'toggle-on',
  VirtualKey: 'virtual-key',
};

function short(type: any) {
  if (typeof wx !== 'undefined') wx.vibrateShort?.({ type });
  return Promise.resolve();
}

export function impactAsync(style: any = ImpactFeedbackStyle.Medium) {
  const type = style === ImpactFeedbackStyle.Soft ? 'light' : style === ImpactFeedbackStyle.Rigid ? 'heavy' : style;
  return short(['light', 'medium', 'heavy'].includes(type) ? type : 'medium');
}
export function notificationAsync(type: any = NotificationFeedbackType.Success) {
  if (type === NotificationFeedbackType.Error) {
    if (typeof wx !== 'undefined') wx.vibrateLong?.();
    return Promise.resolve();
  }
  return short('medium');
}
export function selectionAsync() {
  return short('light');
}
export function performAndroidHapticsAsync() {
  return short('medium');
}
export default {
  impactAsync,
  notificationAsync,
  selectionAsync,
  performAndroidHapticsAsync,
  ImpactFeedbackStyle,
  NotificationFeedbackType,
  AndroidHaptics,
};
