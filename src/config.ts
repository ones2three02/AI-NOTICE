import fs from 'fs';
import path from 'path';
import os from 'os';

export interface PushChannelConfig {
  enabled: boolean;
  key?: string;
  url?: string;
  method?: 'GET' | 'POST';
}

export interface AppConfig {
  port: number;
  channels: {
    bark?: PushChannelConfig;
    pushdeer?: PushChannelConfig;
    serverchan?: PushChannelConfig;
    webhook?: PushChannelConfig;
  };
  delayMs: number;
}

const CONFIG_PATH = path.join(os.homedir(), '.ai-notice.json');

const DEFAULT_CONFIG: AppConfig = {
  port: 3344,
  channels: {
    bark: {
      enabled: false,
      url: 'https://api.day.app/YOUR_KEY/'
    },
    pushdeer: {
      enabled: false,
      key: ''
    },
    serverchan: {
      enabled: false,
      key: ''
    },
    webhook: {
      enabled: false,
      url: '',
      method: 'POST'
    }
  },
  delayMs: 1500
};

export function loadConfig(): AppConfig {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const data = fs.readFileSync(CONFIG_PATH, 'utf-8');
      const loaded = JSON.parse(data);
      // Merge with default config to ensure all fields exist
      return {
        ...DEFAULT_CONFIG,
        ...loaded,
        channels: {
          ...DEFAULT_CONFIG.channels,
          ...loaded.channels
        }
      };
    }
  } catch (error) {
    console.error('Failed to load config, using default:', error);
  }
  return DEFAULT_CONFIG;
}

export function saveConfig(config: AppConfig): void {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
  } catch (error) {
    console.error('Failed to save config:', error);
  }
}
