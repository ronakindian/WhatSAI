import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { Socket } from 'socket.io-client';
import {
  DEFAULT_SERVER_CONFIG,
  loadServerConfig,
  saveServerConfig,
  type ServerConfig,
} from './src/config/storage';
import { AssistantScreen } from './src/screens/AssistantScreen';
import { ChatsScreen } from './src/screens/ChatsScreen';
import { LinkDeviceScreen } from './src/screens/LinkDeviceScreen';
import { ScheduledScreen } from './src/screens/ScheduledScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { apiClient } from './src/services/api';
import {
  presentLocalDraftNotification,
  registerDevicePushToken,
} from './src/services/notifications';
import { connectRealtimeSocket } from './src/services/socket';
import { colors } from './src/theme/colors';
import type {
  AssistantTurn,
  BusyModeSettings,
  GuardrailSettings,
  HealthResponse,
  MessageRecord,
  PairingStatus,
  PendingApproval,
  RateLimitStatus,
  SafetyRule,
  ScheduledMessage,
  ServerToClientEvents,
} from './src/types/api';

type RootTabParamList = {
  Assistant: undefined;
  Chats: undefined;
  Scheduled: undefined;
  Safety: undefined;
  Link: undefined;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

const INITIAL_PAIRING: PairingStatus = {
  state: 'disconnected',
  qr: null,
  qrUpdatedAt: null,
  phone: null,
  displayName: null,
  jid: null,
  lastDisconnectReason: null,
  reconnectAttempts: 0,
  connectedAt: null,
  mockMode: false,
};

const INITIAL_BUSY: BusyModeSettings = {
  enabled: false,
  reason: '',
  draftAndApprove: true,
  cooldownMinutes: 10,
};

const INITIAL_GUARDRAILS: GuardrailSettings = {
  maxMessagesPerMinute: 10,
  minDelayMs: 2000,
  maxDelayMs: 6000,
  listMode: 'off',
  allowGroupAutoReply: false,
};

const INITIAL_RATE: RateLimitStatus = {
  sentLastMinute: 0,
  maxPerMinute: 10,
  remaining: 10,
  windowResetInMs: 0,
};

const NAV_THEME = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    primary: colors.primary,
  },
};

export default function App() {
  const navRef = useNavigationContainerRef<RootTabParamList>();
  const socketRef = useRef<Socket<ServerToClientEvents> | null>(null);

  const [serverConfig, setServerConfig] = useState<ServerConfig>(DEFAULT_SERVER_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [socketError, setSocketError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [pairingStatus, setPairingStatus] = useState<PairingStatus>(INITIAL_PAIRING);
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [scheduledJobs, setScheduledJobs] = useState<ScheduledMessage[]>([]);
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [busyMode, setBusyMode] = useState<BusyModeSettings>(INITIAL_BUSY);
  const [guardrails, setGuardrails] = useState<GuardrailSettings>(INITIAL_GUARDRAILS);
  const [safetyRules, setSafetyRules] = useState<SafetyRule[]>([]);
  const [rateLimit, setRateLimit] = useState<RateLimitStatus>(INITIAL_RATE);
  const [lastIncomingMessage, setLastIncomingMessage] = useState<MessageRecord | null>(null);

  const refreshApprovals = useCallback(async () => {
    try {
      const res = await apiClient.listApprovals('pending');
      setApprovals(res.approvals);
    } catch {
      // ignore transient network errors
    }
  }, []);

  const refreshScheduled = useCallback(async () => {
    try {
      const res = await apiClient.listScheduled();
      setScheduledJobs(res.jobs);
    } catch {
      // ignore
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await apiClient.getSettings();
      setBusyMode(res.busyMode);
      setGuardrails(res.guardrails);
      setSafetyRules(res.safetyRules);
      setRateLimit(res.rateLimitStatus);
    } catch {
      // ignore
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [h, p, hist, sched, appr, settings] = await Promise.all([
        apiClient.getHealth(),
        apiClient.getPairingStatus(),
        apiClient.getAssistantHistory(60),
        apiClient.listScheduled(),
        apiClient.listApprovals('pending'),
        apiClient.getSettings(),
      ]);
      setHealth(h);
      setPairingStatus(p);
      setTurns(hist.turns);
      setScheduledJobs(sched.jobs);
      setApprovals(appr.approvals);
      setBusyMode(settings.busyMode);
      setGuardrails(settings.guardrails);
      setSafetyRules(settings.safetyRules);
      setRateLimit(settings.rateLimitStatus);
    } catch {
      // Server may not be reachable yet until user configures LAN URL on Link Device tab
    }
  }, []);

  useEffect(() => {
    loadServerConfig().then((cfg) => {
      setServerConfig(cfg);
      apiClient.configure(cfg);
      setConfigLoaded(true);
    });
  }, []);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const type = response.notification.request.content.data?.type;
      if (type === 'approval_draft' && navRef.isReady()) {
        navRef.navigate('Assistant');
      }
    });
    return () => sub.remove();
  }, [navRef]);

  useEffect(() => {
    if (!configLoaded) return;

    apiClient.configure(serverConfig);
    void refreshAll();
    void registerDevicePushToken();

    socketRef.current?.disconnect();
    const socket = connectRealtimeSocket(serverConfig, {
      onSocketState: (connected, error) => {
        setSocketConnected(connected);
        setSocketError(error ?? null);
        if (connected) {
          void refreshAll();
        }
      },
      onStatus: (status) => {
        setPairingStatus(status);
      },
      onQr: ({ qr, updatedAt }) => {
        setPairingStatus((prev) => ({ ...prev, qr, qrUpdatedAt: updatedAt }));
      },
      onMessage: (message) => {
        setLastIncomingMessage(message);
      },
      onApprovalCreated: (approval) => {
        setApprovals((prev) => [approval, ...prev.filter((a) => a.id !== approval.id)]);
        void presentLocalDraftNotification(approval.contactName, approval.draftText);
      },
      onApprovalUpdated: (approval) => {
        setApprovals((prev) =>
          approval.status === 'pending'
            ? [approval, ...prev.filter((a) => a.id !== approval.id)]
            : prev.filter((a) => a.id !== approval.id),
        );
      },
      onScheduledUpdated: (job) => {
        setScheduledJobs((prev) => {
          const exists = prev.some((j) => j.id === job.id);
          const next = exists ? prev.map((j) => (j.id === job.id ? job : j)) : [...prev, job];
          return next.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
        });
      },
      onSettingsUpdated: (payload) => {
        setBusyMode(payload.busyMode);
        setGuardrails(payload.guardrails);
        setSafetyRules(payload.safetyRules);
      },
      onRateUpdated: (rate) => {
        setRateLimit(rate);
      },
    });

    socketRef.current = socket;
    return () => {
      socket.disconnect();
    };
  }, [configLoaded, serverConfig, refreshAll]);

  const handleSaveServerConfig = async (next: ServerConfig) => {
    const saved = await saveServerConfig(next);
    setServerConfig(saved);
  };

  const pendingScheduledCount = scheduledJobs.filter((j) => j.status === 'pending').length;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }} edges={['top']}>
        <StatusBar style="light" />
        <NavigationContainer ref={navRef} theme={NAV_THEME}>
        <Tab.Navigator
          screenOptions={({ route }) => ({
            headerShown: false,
            tabBarActiveTintColor: colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle: {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
            },
            tabBarIcon: ({ color, size }) => {
              const name =
                route.name === 'Assistant'
                  ? 'chatbubbles-outline'
                  : route.name === 'Chats'
                    ? 'chatbox-ellipses-outline'
                    : route.name === 'Scheduled'
                      ? 'time-outline'
                      : route.name === 'Safety'
                        ? 'shield-checkmark-outline'
                        : 'qr-code-outline';
              return <Ionicons name={name} size={size} color={color} />;
            },
          })}
        >
          <Tab.Screen
            name="Assistant"
            options={{
              tabBarBadge: approvals.length > 0 ? approvals.length : undefined,
              tabBarBadgeStyle: { backgroundColor: colors.warning, color: colors.bg },
            }}
          >
            {() => (
              <AssistantScreen
                pairingStatus={pairingStatus}
                socketConnected={socketConnected}
                turns={turns}
                pendingApprovals={approvals}
                onTurnsChange={setTurns}
                onRefreshApprovals={refreshApprovals}
                onRefreshAll={refreshAll}
              />
            )}
          </Tab.Screen>

          <Tab.Screen name="Chats">
            {() => <ChatsScreen lastIncomingMessage={lastIncomingMessage} />}
          </Tab.Screen>

          <Tab.Screen
            name="Scheduled"
            options={{
              tabBarBadge: pendingScheduledCount > 0 ? pendingScheduledCount : undefined,
            }}
          >
            {() => <ScheduledScreen jobs={scheduledJobs} onRefresh={refreshScheduled} />}
          </Tab.Screen>

          <Tab.Screen name="Safety">
            {() => (
              <SettingsScreen
                busyMode={busyMode}
                guardrails={guardrails}
                safetyRules={safetyRules}
                rateLimit={rateLimit}
                onRefresh={refreshSettings}
              />
            )}
          </Tab.Screen>

          <Tab.Screen name="Link" options={{ title: 'Link Device' }}>
            {() => (
              <LinkDeviceScreen
                serverConfig={serverConfig}
                socketConnected={socketConnected}
                socketError={socketError}
                pairingStatus={pairingStatus}
                health={health}
                onSaveServerConfig={handleSaveServerConfig}
                onRefresh={refreshAll}
              />
            )}
          </Tab.Screen>
          </Tab.Navigator>
        </NavigationContainer>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
