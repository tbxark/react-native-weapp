export const DEFAULT_ACTION_IDENTIFIER = 'expo.modules.notifications.actions.DEFAULT';

export enum PermissionStatus {
  UNDETERMINED = 'undetermined',
  DENIED = 'denied',
  GRANTED = 'granted',
}

export enum IosAlertStyle {
  NONE = 0,
  BANNER = 1,
  ALERT = 2,
}

export enum IosAllowsPreviews {
  NEVER = 0,
  ALWAYS = 1,
  WHEN_AUTHENTICATED = 2,
}

export enum IosAuthorizationStatus {
  NOT_DETERMINED = 0,
  DENIED = 1,
  AUTHORIZED = 2,
  PROVISIONAL = 3,
  EPHEMERAL = 4,
}

export enum AndroidNotificationVisibility {
  UNKNOWN = 0,
  PUBLIC = 1,
  PRIVATE = 2,
  SECRET = 3,
}

export enum AndroidAudioContentType {
  UNKNOWN = 0,
  SPEECH = 1,
  MUSIC = 2,
  MOVIE = 3,
  SONIFICATION = 4,
}

export enum AndroidImportance {
  UNKNOWN = 0,
  UNSPECIFIED = 1,
  NONE = 2,
  MIN = 3,
  LOW = 4,
  DEFAULT = 5,
  HIGH = 6,
  MAX = 7,
}

export enum AndroidAudioUsage {
  UNKNOWN = 0,
  MEDIA = 1,
  VOICE_COMMUNICATION = 2,
  VOICE_COMMUNICATION_SIGNALLING = 3,
  ALARM = 4,
  NOTIFICATION = 5,
  NOTIFICATION_RINGTONE = 6,
  NOTIFICATION_COMMUNICATION_REQUEST = 7,
  NOTIFICATION_COMMUNICATION_INSTANT = 8,
  NOTIFICATION_COMMUNICATION_DELAYED = 9,
  NOTIFICATION_EVENT = 10,
  ASSISTANCE_ACCESSIBILITY = 11,
  ASSISTANCE_NAVIGATION_GUIDANCE = 12,
  ASSISTANCE_SONIFICATION = 13,
  GAME = 14,
}

export enum SchedulableTriggerInputTypes {
  CALENDAR = 'calendar',
  DAILY = 'daily',
  WEEKLY = 'weekly',
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
  DATE = 'date',
  TIME_INTERVAL = 'timeInterval',
}

export enum AndroidNotificationPriority {
  MIN = 'min',
  LOW = 'low',
  DEFAULT = 'default',
  HIGH = 'high',
  MAX = 'max',
}

export enum BackgroundNotificationTaskResult {
  NewData = 0,
  NoData = 1,
  Failed = 2,
}

function unavailableError(method: string) {
  return Object.assign(
    new Error(
      `[react-native-weapp] expo-notifications.${method} is unavailable: WeChat per-template subscription results are not Expo push tokens, device notification permissions, or OS notifications`,
    ),
    { code: 'ERR_NOTIFICATIONS_UNAVAILABLE' },
  );
}

function unsupportedAsync(method: string) {
  return async (..._args: unknown[]): Promise<never> => {
    throw unavailableError(method);
  };
}

function unsupportedSync(method: string) {
  return (..._args: unknown[]): never => {
    throw unavailableError(method);
  };
}

export const getDevicePushTokenAsync = unsupportedAsync('getDevicePushTokenAsync');
export const unregisterForNotificationsAsync = unsupportedAsync('unregisterForNotificationsAsync');
export const getExpoPushTokenAsync = unsupportedAsync('getExpoPushTokenAsync');
export const subscribeToTopicAsync = unsupportedAsync('subscribeToTopicAsync');
export const unsubscribeFromTopicAsync = unsupportedAsync('unsubscribeFromTopicAsync');
export const getPresentedNotificationsAsync = unsupportedAsync('getPresentedNotificationsAsync');
export const dismissNotificationAsync = unsupportedAsync('dismissNotificationAsync');
export const dismissAllNotificationsAsync = unsupportedAsync('dismissAllNotificationsAsync');
export const getNotificationChannelsAsync = unsupportedAsync('getNotificationChannelsAsync');
export const getNotificationChannelAsync = unsupportedAsync('getNotificationChannelAsync');
export const setNotificationChannelAsync = unsupportedAsync('setNotificationChannelAsync');
export const deleteNotificationChannelAsync = unsupportedAsync('deleteNotificationChannelAsync');
export const getNotificationChannelGroupsAsync = unsupportedAsync('getNotificationChannelGroupsAsync');
export const getNotificationChannelGroupAsync = unsupportedAsync('getNotificationChannelGroupAsync');
export const setNotificationChannelGroupAsync = unsupportedAsync('setNotificationChannelGroupAsync');
export const deleteNotificationChannelGroupAsync = unsupportedAsync('deleteNotificationChannelGroupAsync');
export const getBadgeCountAsync = unsupportedAsync('getBadgeCountAsync');
export const setBadgeCountAsync = unsupportedAsync('setBadgeCountAsync');
export const getAllScheduledNotificationsAsync = unsupportedAsync('getAllScheduledNotificationsAsync');
export const scheduleNotificationAsync = unsupportedAsync('scheduleNotificationAsync');
export const cancelScheduledNotificationAsync = unsupportedAsync('cancelScheduledNotificationAsync');
export const cancelAllScheduledNotificationsAsync = unsupportedAsync('cancelAllScheduledNotificationsAsync');
export const getNotificationCategoriesAsync = unsupportedAsync('getNotificationCategoriesAsync');
export const setNotificationCategoryAsync = unsupportedAsync('setNotificationCategoryAsync');
export const deleteNotificationCategoryAsync = unsupportedAsync('deleteNotificationCategoryAsync');
export const getNextTriggerDateAsync = unsupportedAsync('getNextTriggerDateAsync');
export const setAutoServerRegistrationEnabledAsync = unsupportedAsync('setAutoServerRegistrationEnabledAsync');
export const registerTaskAsync = unsupportedAsync('registerTaskAsync');
export const unregisterTaskAsync = unsupportedAsync('unregisterTaskAsync');
export const getLastNotificationResponseAsync = unsupportedAsync('getLastNotificationResponseAsync');
export const clearLastNotificationResponseAsync = unsupportedAsync('clearLastNotificationResponseAsync');
export const getPermissionsAsync = unsupportedAsync('getPermissionsAsync');
export const requestPermissionsAsync = unsupportedAsync('requestPermissionsAsync');
export const getExactAlarmPermissionsAsync = unsupportedAsync('getExactAlarmPermissionsAsync');
export const requestExactAlarmPermissionsAsync = unsupportedAsync('requestExactAlarmPermissionsAsync');

export const addPushTokenListener = unsupportedSync('addPushTokenListener');
export const addNotificationReceivedListener = unsupportedSync('addNotificationReceivedListener');
export const addNotificationsDroppedListener = unsupportedSync('addNotificationsDroppedListener');
export const addNotificationResponseReceivedListener = unsupportedSync('addNotificationResponseReceivedListener');
export const getLastNotificationResponse = unsupportedSync('getLastNotificationResponse');
export const clearLastNotificationResponse = unsupportedSync('clearLastNotificationResponse');
export const addNotificationResponseClearedListener = unsupportedSync('addNotificationResponseClearedListener');
export const setNotificationHandler = unsupportedSync('setNotificationHandler');
export const useLastNotificationResponse = unsupportedSync('useLastNotificationResponse');
