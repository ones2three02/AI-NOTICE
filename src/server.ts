import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadConfig, saveConfig, AppConfig } from './config.js';
import { sendNotification } from './notifier.js';
import { getServiceStatus, installService, uninstallService, startService, stopService } from './daemon.js';
import { AntigravityMonitor } from './monitor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_DIR = path.resolve(__dirname, '..');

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
      const { title, body } = req.body;
      const results = await sendNotification(
        title || 'AI-Notice 测试推送',
        body || '您的推送通道配置成功！这是一个测试通知。'
      );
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
