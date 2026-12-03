import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getBadgeCountAsync, setBadgeCountAsync } from 'expo-notifications';
export const notificationSurface = { Platform, Notifications, getBadgeCountAsync, setBadgeCountAsync };
