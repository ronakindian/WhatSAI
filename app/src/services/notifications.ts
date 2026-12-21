import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { apiClient } from './api';

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch {
  // expo-notifications may be partially disabled in Expo Go on Android
}

export async function registerDevicePushToken(): Promise<string | null> {
  if (!Device.isDevice) {
    return null;
  }

  try {
    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== 'granted') {
      return null;
    }

    if (Platform.OS === 'android') {
      try {
        await Notifications.setNotificationChannelAsync('draft-approvals', {
          name: 'Draft Approvals',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#00A884',
        });
      } catch {
        // Ignored inside Expo Go on Android (SDK 53+ limits native notification channels)
      }
    }

    const tokenRes = await Notifications.getExpoPushTokenAsync();
    const token = tokenRes.data;
    if (token) {
      await apiClient.registerPushToken({
        token,
        platform: Platform.OS,
        deviceName: Device.modelName ?? undefined,
      });
    }
    return token;
  } catch {
    // Remote push tokens require a development build on Android (unavailable in Expo Go).
    // Live Draft & Approve cards continue working over Socket.IO.
    return null;
  }
}

export async function presentLocalDraftNotification(contactName: string, draftText: string): Promise<void> {
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `Draft ready for ${contactName}`,
        body: draftText,
        data: { type: 'approval_draft' },
      },
      trigger: null,
    });
  } catch {
    // Ignore when notification permissions are unavailable
  }
}
