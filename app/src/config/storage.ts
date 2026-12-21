import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY_SERVER_CONFIG = 'whatsai.server_config.v1';

export interface ServerConfig {
  serverUrl: string;
  apiToken: string;
}

export const DEFAULT_SERVER_CONFIG: ServerConfig = {
  serverUrl: 'http://192.168.1.100:3001',
  apiToken: '',
};

export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export async function loadServerConfig(): Promise<ServerConfig> {
  try {
    const raw = await AsyncStorage.getItem(KEY_SERVER_CONFIG);
    if (!raw) return DEFAULT_SERVER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ServerConfig>;
    return {
      serverUrl: normalizeServerUrl(parsed.serverUrl || DEFAULT_SERVER_CONFIG.serverUrl),
      apiToken: typeof parsed.apiToken === 'string' ? parsed.apiToken.trim() : '',
    };
  } catch {
    return DEFAULT_SERVER_CONFIG;
  }
}

export async function saveServerConfig(config: ServerConfig): Promise<ServerConfig> {
  const clean: ServerConfig = {
    serverUrl: normalizeServerUrl(config.serverUrl),
    apiToken: config.apiToken.trim(),
  };
  await AsyncStorage.setItem(KEY_SERVER_CONFIG, JSON.stringify(clean));
  return clean;
}
