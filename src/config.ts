import fs from 'fs';
import path from 'path';
import os from 'os';

export interface PushChannelConfig {
  enabled: boolean;
  key?: string;
  url?: string;
  method?: 'GET' | 'POST';
}

export interface MessageTemplateConfig {
  titleTemplate?: string;
  bodyTemplate?: string;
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
  templates?: MessageTemplateConfig;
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
  delayMs: 1500,
  templates: {
    titleTemplate: '[AI-Notice] 智能体执行挂起 · 等待确认 (第 {step} 步)',
    bodyTemplate: '====================================\n  AI-NOTICE 状态告警 (SESSION PENDING)\n====================================\n会话编号: {session}\n执行步数: Step #{step}\n触发时间: {time}\n检测通道: {source}\n当前状态: ⚠️ {status}\n\n------------------------------------\n  工 具 调 用 明 细 (TOOL CALLS)\n------------------------------------\n{details}\n\n------------------------------------\n  说 明\n------------------------------------\n当前任务正在请求敏感工具授权或正在交互提问，系统已临时挂起进程。请回到电脑前完成授权以继续执行。'
  }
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
        },
        templates: {
          ...DEFAULT_CONFIG.templates,
          ...loaded.templates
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
