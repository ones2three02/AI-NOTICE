import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadConfig, saveConfig, AppConfig } from './config.js';
import { sendNotification } from './notifier.js';
import { getServiceStatus, installService, uninstallService, startService, stopService } from './daemon.js';
import { AntigravityMonitor } from './monitor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Detect if running from a packaged executable
const isPackaged = !process.execPath.endsWith('node') && !process.execPath.endsWith('bun');
const PROJECT_DIR = isPackaged 
  ? path.dirname(process.execPath) 
  : path.resolve(__dirname, '..');

export function startWebServer(monitor?: AntigravityMonitor): void {
  const app = express();
  app.use(express.json());
  
  // Static files for Web UI
  app.use(express.static(path.join(PROJECT_DIR, 'public')));
  
  // Clients listening to live events
  const sseClients: any[] = [];
  
  if (monitor) {
    monitor.onEvent = (event) => {
      // Broadcast to all connected Web UI clients
      const dataStr = `data: ${JSON.stringify(event)}\n\n`;
      sseClients.forEach(res => res.write(dataStr));
    };
  }

  // 1. SSE Endpoint for real-time logs & notifications
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    
    // Add client
    sseClients.push(res);
    
    // Connection keep-alive ping
    const keepAliveTimer = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);
    
    req.on('close', () => {
      clearInterval(keepAliveTimer);
      const index = sseClients.indexOf(res);
      if (index !== -1) {
        sseClients.splice(index, 1);
      }
    });
  });

  // 2. Load Config
  app.get('/api/config', (req, res) => {
    res.json(loadConfig());
  });

  // 3. Save Config
  app.post('/api/config', (req, res) => {
    try {
      const config: AppConfig = req.body;
      saveConfig(config);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save config' });
    }
  });

  // 4. Test Notification
  app.post('/api/test', async (req, res) => {
    try {
      const config = loadConfig();
      
      const step = 99;
      const toolNames = 'run_command, ask_permission';
      const details = '命令: npm run test\n权限请求: write_file -> /Users/croodslee/workspace';
      
      const time = new Date().toLocaleString('zh-CN', { hour12: false });
      const session = 'test-session-95e7c237';
      const source = '测试控制台';
      const status = '测试挂起模拟';

      const titleTemplate = config.templates?.titleTemplate || 'Antigravity 需要您的确认';
      const bodyTemplate = config.templates?.bodyTemplate || '在第 {step} 步卡住了，等待您的确认授权。详情如下：\n{details}';

      const parseTemplate = (tmpl: string) => {
        return tmpl
          .replace(/{step}/g, String(step))
          .replace(/{tools}/g, toolNames)
          .replace(/{details}/g, details)
          .replace(/{time}/g, time)
          .replace(/{session}/g, session)
          .replace(/{source}/g, source)
          .replace(/{status}/g, status);
      };

      const title = parseTemplate(titleTemplate);
      const body = parseTemplate(bodyTemplate);

      const results = await sendNotification(title, body);
      res.json({ success: true, results });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to send test push' });
    }
  });

  // 5. System & Service Status
  app.get('/api/status', (req, res) => {
    const serviceStatus = getServiceStatus();
    res.json({
      service: serviceStatus,
      systemTime: new Date().toISOString()
    });
  });

  // 6. Install Service
  app.post('/api/service/install', (req, res) => {
    try {
      installService();
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to install service' });
    }
  });

  // 7. Uninstall Service
  app.post('/api/service/uninstall', (req, res) => {
    try {
      uninstallService();
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to uninstall service' });
    }
  });

  // 8. Start Service
  app.post('/api/service/start', (req, res) => {
    try {
      startService();
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to start service' });
    }
  });

  // 9. Stop Service
  app.post('/api/service/stop', (req, res) => {
    try {
      stopService();
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to stop service' });
    }
  });

  const config = loadConfig();
  const port = config.port || 3344;
  
  app.listen(port, () => {
    console.log(`[Web Server] Config dashboard running at http://localhost:${port}`);
  });
}
