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
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { BrandLogo } from '../components/BrandLogo';
import { StatusBadge } from '../components/StatusBadge';
import type { ServerConfig } from '../config/storage';
import { apiClient } from '../services/api';
import { colors } from '../theme/colors';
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
  const [urlInput, setUrlInput] = useState(serverConfig.serverUrl);
  const [tokenInput, setTokenInput] = useState(serverConfig.apiToken);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  const handleSaveConfig = async () => {
    if (!urlInput.trim().startsWith('http')) {
      Alert.alert('Invalid URL', 'Server URL should start with http:// or https://');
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
      Alert.alert('Reconnect Failed', err instanceof Error ? err.message : 'Unable to reconnect.');
    } finally {
      setActing(false);
    }
  };

  const handleLogout = () => {
    Alert.alert(
      'Unlink WhatsApp session?',
      'This clears auth_state on your server and generates a fresh QR code.',
      [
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
              Alert.alert('Logout Failed', err instanceof Error ? err.message : 'Unable to logout.');
            } finally {
              setActing(false);
            }
          },
        },
      ],
    );
  };

  const openScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Camera Needed', 'Grant camera permission to scan a server config QR code.');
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
      // Check raw URL fallback
    }

    if (data.startsWith('http://') || data.startsWith('https://')) {
      setUrlInput(data);
      void onSaveServerConfig({ serverUrl: data, apiToken: tokenInput });
    } else {
      Alert.alert('Unrecognized QR', 'Expected a JSON payload with serverUrl or an http(s) URL.');
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={styles.headerBrand}>
          <BrandLogo size={28} />
          <Text style={styles.headerTitle}>Link Device</Text>
        </View>
        <StatusBadge state={pairingStatus.state} socketConnected={socketConnected} />
      </View>

      {/* WhatsApp QR Pairing Card */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>WhatsApp Web Session</Text>

        {pairingStatus.qr ? (
          <View style={styles.qrBox}>
            <View style={styles.qrWhite}>
              <QRCode value={pairingStatus.qr} size={220} backgroundColor="#FFFFFF" color="#112131" />
            </View>
            <Text style={styles.hintCenter}>
              Open WhatsApp → Linked Devices → Link a Device and scan this live QR code.
            </Text>
          </View>
        ) : pairingStatus.state === 'connected' ? (
          <View style={styles.connectedBox}>
            <Ionicons name="checkmark-circle" size={44} color={colors.primary} />
            <Text style={styles.connectedTitle}>
              {pairingStatus.displayName || 'WhatsApp Linked'}
            </Text>
            <Text style={styles.hint} selectable>
              {pairingStatus.phone ? `+${pairingStatus.phone}` : pairingStatus.jid || 'Active session'}
            </Text>
            {pairingStatus.mockMode ? (
              <View style={styles.mockPill}>
                <Text style={styles.mockText}>MOCK ADAPTER ACTIVE</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.connectedBox}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.hintCenter}>
              {pairingStatus.lastDisconnectReason || 'Waiting for WhatsApp bridge QR code…'}
            </Text>
          </View>
        )}

        <View style={styles.btnRow}>
          <Pressable style={[styles.btn, styles.secondaryBtn]} onPress={handleReconnect} disabled={acting}>
            <Text style={styles.secondaryBtnText}>Reconnect</Text>
          </Pressable>
          <Pressable style={[styles.btn, styles.dangerBtn]} onPress={handleLogout} disabled={acting}>
            <Text style={styles.dangerBtnText}>Unlink / New QR</Text>
          </Pressable>
        </View>
      </View>

      {/* Connection Health */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Live Bridge Health</Text>
        <View style={styles.statGrid}>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Socket.IO</Text>
            <Text style={[styles.statValue, { color: socketConnected ? colors.primary : colors.danger }]}>
              {socketConnected ? 'Online' : 'Offline'}
            </Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Gemini AI</Text>
            <Text style={styles.statValue}>
              {health ? (health.geminiConfigured ? 'Live' : 'Offline Mode') : '—'}
            </Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Pending Drafts</Text>
            <Text style={styles.statValue}>{health ? health.pendingApprovals : '—'}</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Uptime</Text>
            <Text style={styles.statValue}>{health ? `${health.uptimeSeconds}s` : '—'}</Text>
          </View>
        </View>
        {socketError ? <Text style={styles.errText}>Socket error: {socketError}</Text> : null}
      </View>

      {/* Server Config */}
      <View style={styles.card}>
        <View style={styles.configHeader}>
          <Text style={styles.sectionTitle}>Server Bridge Config</Text>
          <Pressable style={styles.scanBtn} onPress={() => void openScanner()}>
            <Ionicons name="qr-code-outline" size={16} color={colors.primary} />
            <Text style={styles.scanBtnText}>Scan Server QR</Text>
          </Pressable>
        </View>

        <Text style={styles.fieldLabel}>Server URL</Text>
        <View style={styles.inputWithBtn}>
          <TextInput
            style={[styles.input, styles.flexInput]}
            value={urlInput}
            onChangeText={setUrlInput}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://your-app.up.railway.app"
            placeholderTextColor={colors.textDim}
          />
          <Pressable
            style={styles.pasteBtn}
            onPress={() => void Clipboard.getStringAsync().then((t) => t && setUrlInput(t.trim()))}
          >
            <Ionicons name="clipboard-outline" size={18} color={colors.primary} />
          </Pressable>
        </View>

        <Text style={styles.fieldLabel}>API Auth Token</Text>
        <View style={styles.inputWithBtn}>
          <TextInput
            style={[styles.input, styles.flexInput]}
            value={tokenInput}
            onChangeText={setTokenInput}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            placeholder="Matches API_AUTH_TOKEN on server"
            placeholderTextColor={colors.textDim}
          />
          <Pressable
            style={styles.pasteBtn}
            onPress={() => void Clipboard.getStringAsync().then((t) => t && setTokenInput(t.trim()))}
          >
            <Ionicons name="clipboard-outline" size={18} color={colors.primary} />
          </Pressable>
        </View>

        <Pressable style={styles.primaryBtn} onPress={() => void handleSaveConfig()} disabled={saving}>
          <Text style={styles.primaryBtnText}>{saving ? 'Connecting…' : 'Save & Connect'}</Text>
        </Pressable>
      </View>

      <Modal visible={scannerOpen} animationType="slide">
        <View style={styles.scannerContainer}>
          <CameraView
            style={StyleSheet.absoluteFill}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={onBarcodeScanned}
          />
          <Pressable style={styles.closeScanner} onPress={() => setScannerOpen(false)}>
            <Text style={styles.primaryBtnText}>Close Scanner</Text>
          </Pressable>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, gap: 14, paddingBottom: 32 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerBrand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  headerTitle: { color: colors.text, fontSize: 19, fontWeight: '700' },
  card: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionTitle: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  qrBox: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  qrWhite: { padding: 14, backgroundColor: '#FFFFFF', borderRadius: 14 },
  connectedBox: { alignItems: 'center', gap: 8, paddingVertical: 18 },
  connectedTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  hint: { color: colors.textMuted, fontSize: 13 },
  hintCenter: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  mockPill: {
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  mockText: { color: colors.warning, fontSize: 10, fontWeight: '700' },
  btnRow: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  secondaryBtn: { backgroundColor: colors.primarySoft },
  secondaryBtnText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  dangerBtn: { backgroundColor: colors.dangerSoft },
  dangerBtnText: { color: colors.danger, fontWeight: '700', fontSize: 13 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statItem: {
    width: '47%',
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  statLabel: { color: colors.textMuted, fontSize: 11 },
  statValue: { color: colors.text, fontSize: 15, fontWeight: '700' },
  errText: { color: colors.danger, fontSize: 12 },
  configHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  scanBtnText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  fieldLabel: { color: colors.textMuted, fontSize: 12 },
  input: {
    backgroundColor: colors.surfaceInput,
    color: colors.text,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  inputWithBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flexInput: {
    flex: 1,
  },
  pasteBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 2,
  },
  primaryBtnText: { color: colors.white, fontWeight: '700', fontSize: 14 },
  scannerContainer: { flex: 1, backgroundColor: '#000', justifyContent: 'flex-end', padding: 24 },
  closeScanner: {
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
});
