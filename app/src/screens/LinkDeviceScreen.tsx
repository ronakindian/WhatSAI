import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandLogo } from '../components/BrandLogo';
import { GlassBackdrop } from '../components/GlassBackdrop';
import { GlassCard } from '../components/GlassCard';
import { StatusBadge } from '../components/StatusBadge';
import type { ServerConfig } from '../config/storage';
import { apiClient } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import type { HealthResponse, PairingStatus } from '../types/api';

interface Props {
  serverConfig: ServerConfig;
  socketConnected: boolean;
  socketError: string | null;
  pairingStatus: PairingStatus;
  health: HealthResponse | null;
  onSaveServerConfig: (config: ServerConfig) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function LinkDeviceScreen({
  serverConfig,
  socketConnected,
  socketError,
  pairingStatus,
  health,
  onSaveServerConfig,
  onRefresh,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const tabClearance = Math.max(insets.bottom, 10) + 96;

  const [urlInput, setUrlInput] = useState(serverConfig.serverUrl);
  const [tokenInput, setTokenInput] = useState(serverConfig.apiToken);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  const handleSaveConfig = async () => {
    if (!urlInput.trim().startsWith('http')) {
      Alert.alert('Invalid URL', 'Use http:// or https://');
      return;
    }
    setSaving(true);
    try {
      await onSaveServerConfig({
        serverUrl: urlInput.trim(),
        apiToken: tokenInput.trim(),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReconnect = async () => {
    setActing(true);
    try {
      await apiClient.reconnectWhatsApp();
      await onRefresh();
    } catch (err) {
      Alert.alert('Reconnect failed', err instanceof Error ? err.message : 'Unable to reconnect.');
    } finally {
      setActing(false);
    }
  };

  const handleLogout = () => {
    Alert.alert('Unlink WhatsApp?', 'Clears the server session and shows a new QR code.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unlink',
        style: 'destructive',
        onPress: async () => {
          setActing(true);
          try {
            await apiClient.logoutWhatsApp();
            await onRefresh();
          } catch (err) {
            Alert.alert('Unlink failed', err instanceof Error ? err.message : 'Unable to unlink.');
          } finally {
            setActing(false);
          }
        },
      },
    ]);
  };

  const openScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Camera needed', 'Allow camera access to scan a server QR code.');
        return;
      }
    }
    setScannerOpen(true);
  };

  const onBarcodeScanned = ({ data }: { data: string }) => {
    setScannerOpen(false);
    try {
      const parsed = JSON.parse(data) as { serverUrl?: string; apiToken?: string };
      if (parsed.serverUrl) {
        setUrlInput(parsed.serverUrl);
        setTokenInput(parsed.apiToken ?? '');
        void onSaveServerConfig({
          serverUrl: parsed.serverUrl,
          apiToken: parsed.apiToken ?? '',
        });
        return;
      }
    } catch {
      // Fallback to raw URL
    }

    if (data.startsWith('http://') || data.startsWith('https://')) {
      setUrlInput(data);
      void onSaveServerConfig({ serverUrl: data, apiToken: tokenInput });
    } else {
      Alert.alert('Unrecognized QR', 'Expected a server URL or pairing QR.');
    }
  };

  return (
    <GlassBackdrop>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <BlurView
          intensity={32}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.headerTint }]}
        />
        <View style={styles.headerRow}>
          <View style={styles.headerBrand}>
            <BrandLogo size={28} />
            <Text style={[styles.title, { color: colors.text }]}>Link</Text>
          </View>
          <StatusBadge state={pairingStatus.state} socketConnected={socketConnected} />
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: tabClearance }}>
        <GlassCard highlight={pairingStatus.state === 'connected'} delay={0}>
          <Text style={[styles.sectionTitle, { color: colors.primaryBright }]}>WhatsApp</Text>

          {pairingStatus.qr ? (
            <View style={styles.qrBox}>
              <View style={styles.qrWhite}>
                <QRCode value={pairingStatus.qr} size={210} backgroundColor="#FFFFFF" color="#112131" />
              </View>
              <Text style={[styles.hintCenter, { color: colors.textMuted }]}>
                WhatsApp → Linked Devices → Scan QR
              </Text>
            </View>
          ) : pairingStatus.state === 'connected' ? (
            <View style={styles.connectedBox}>
              <Ionicons name="checkmark-circle" size={44} color={colors.primaryBright} />
              <Text style={[styles.connectedTitle, { color: colors.text }]}>
                {pairingStatus.displayName || 'Connected'}
              </Text>
              <Text style={[styles.hint, { color: colors.textMuted }]} selectable>
                {pairingStatus.phone ? `+${pairingStatus.phone}` : pairingStatus.jid || 'Active'}
              </Text>
            </View>
          ) : (
            <View style={styles.connectedBox}>
              <ActivityIndicator size="large" color={colors.primaryBright} />
              <Text style={[styles.hintCenter, { color: colors.textMuted }]}>
                {pairingStatus.lastDisconnectReason || 'Waiting for QR…'}
              </Text>
            </View>
          )}

          <View style={styles.btnRow}>
            <Pressable
              style={[
                styles.btn,
                { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primaryBorder },
              ]}
              onPress={handleReconnect}
              disabled={acting}
            >
              <Text style={[styles.btnText, { color: colors.primaryBright }]}>Reconnect</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, { backgroundColor: colors.dangerSoft }]}
              onPress={handleLogout}
              disabled={acting}
            >
              <Text style={[styles.btnText, { color: colors.danger }]}>New QR</Text>
            </Pressable>
          </View>
        </GlassCard>

        <GlassCard delay={55}>
          <Text style={[styles.sectionTitle, { color: colors.primaryBright }]}>Status</Text>
          <View style={styles.statGrid}>
            <View
              style={[
                styles.statItem,
                { backgroundColor: colors.glassHighlight, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Bridge</Text>
              <Text
                style={[
                  styles.statValue,
                  { color: socketConnected ? colors.primaryBright : colors.danger },
                ]}
              >
                {socketConnected ? 'Online' : 'Offline'}
              </Text>
            </View>
            <View
              style={[
                styles.statItem,
                { backgroundColor: colors.glassHighlight, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Gemini</Text>
              <Text style={[styles.statValue, { color: colors.text }]}>
                {health ? (health.geminiConfigured ? 'Ready' : 'Offline') : '—'}
              </Text>
            </View>
            <View
              style={[
                styles.statItem,
                { backgroundColor: colors.glassHighlight, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Drafts</Text>
              <Text style={[styles.statValue, { color: colors.text }]}>
                {health ? health.pendingApprovals : '—'}
              </Text>
            </View>
            <View
              style={[
                styles.statItem,
                { backgroundColor: colors.glassHighlight, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Uptime</Text>
              <Text style={[styles.statValue, { color: colors.text }]}>
                {health ? `${health.uptimeSeconds}s` : '—'}
              </Text>
            </View>
          </View>
          {socketError ? (
            <Text style={[styles.errText, { color: colors.danger }]}>{socketError}</Text>
          ) : null}
        </GlassCard>

        <GlassCard delay={110}>
          <View style={styles.configHeader}>
            <Text style={[styles.sectionTitle, { color: colors.primaryBright }]}>Server</Text>
            <Pressable
              style={[
                styles.scanBtn,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
              onPress={() => void openScanner()}
            >
              <Ionicons name="qr-code-outline" size={14} color={colors.primaryBright} />
              <Text style={[styles.scanBtnText, { color: colors.primaryBright }]}>Scan QR</Text>
            </Pressable>
          </View>

          <View style={styles.inputWithBtn}>
            <TextInput
              style={[
                styles.input,
                styles.flexInput,
                {
                  backgroundColor: colors.surfaceInput,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={urlInput}
              onChangeText={setUrlInput}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://your-app.up.railway.app"
              placeholderTextColor={colors.textDim}
            />
            <Pressable
              style={[
                styles.pasteBtn,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
              onPress={() => void Clipboard.getStringAsync().then((t) => t && setUrlInput(t.trim()))}
            >
              <Ionicons name="clipboard-outline" size={17} color={colors.primaryBright} />
            </Pressable>
          </View>

          <View style={styles.inputWithBtn}>
            <TextInput
              style={[
                styles.input,
                styles.flexInput,
                {
                  backgroundColor: colors.surfaceInput,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={tokenInput}
              onChangeText={setTokenInput}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder="API auth token"
              placeholderTextColor={colors.textDim}
            />
            <Pressable
              style={[
                styles.pasteBtn,
                { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
              ]}
              onPress={() => void Clipboard.getStringAsync().then((t) => t && setTokenInput(t.trim()))}
            >
              <Ionicons name="clipboard-outline" size={17} color={colors.primaryBright} />
            </Pressable>
          </View>

          <Pressable
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={() => void handleSaveConfig()}
            disabled={saving}
          >
            <Text style={[styles.primaryBtnText, { color: colors.white }]}>
              {saving ? 'Connecting…' : 'Save & connect'}
            </Text>
          </Pressable>
        </GlassCard>
      </ScrollView>

      <Modal visible={scannerOpen} animationType="slide">
        <View style={styles.scannerContainer}>
          <CameraView
            style={StyleSheet.absoluteFill}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={onBarcodeScanned}
          />
          <Pressable
            style={[styles.closeScanner, { backgroundColor: colors.primary }]}
            onPress={() => setScannerOpen(false)}
          >
            <Text style={[styles.primaryBtnText, { color: colors.white }]}>Close</Text>
          </Pressable>
        </View>
      </Modal>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  header: { overflow: 'hidden', borderBottomWidth: 1 },
  headerRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerBrand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  sectionTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  qrBox: { alignItems: 'center', gap: 10, paddingVertical: 6 },
  qrWhite: { padding: 14, backgroundColor: '#FFFFFF', borderRadius: 18 },
  connectedBox: { alignItems: 'center', gap: 6, paddingVertical: 14 },
  connectedTitle: { fontSize: 17, fontWeight: '700' },
  hint: { fontSize: 13 },
  hintCenter: { fontSize: 13, textAlign: 'center' },
  btnRow: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, paddingVertical: 10, borderRadius: 999, alignItems: 'center' },
  btnText: { fontWeight: '700', fontSize: 13 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statItem: { width: '47%', borderWidth: 1, borderRadius: 14, padding: 11, gap: 2 },
  statLabel: { fontSize: 11 },
  statValue: { fontSize: 15, fontWeight: '700' },
  errText: { fontSize: 12 },
  configHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  scanBtnText: { fontSize: 12, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 10, fontSize: 14 },
  inputWithBtn: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flexInput: { flex: 1 },
  pasteBtn: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  primaryBtn: { borderRadius: 999, paddingVertical: 11, alignItems: 'center' },
  primaryBtnText: { fontWeight: '700', fontSize: 14 },
  scannerContainer: { flex: 1, backgroundColor: '#000', justifyContent: 'flex-end', padding: 24 },
  closeScanner: { paddingVertical: 14, borderRadius: 999, alignItems: 'center' },
});
