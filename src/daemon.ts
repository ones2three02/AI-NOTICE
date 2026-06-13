import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVICE_LABEL = 'com.ones2three02.ai-notice';
const PLIST_PATH = path.join(os.homedir(), 'Library', 'LaunchAgents', `${SERVICE_LABEL}.plist`);
const PROJECT_DIR = path.resolve(__dirname, '..');

export function getServiceStatus(): { loaded: boolean; pid?: number; lastExitCode?: number } {
  try {
    const output = execSync(`launchctl list | grep ${SERVICE_LABEL}`, { encoding: 'utf-8' });
    const parts = output.trim().split(/\s+/);
    if (parts.length >= 3) {
      const pid = parseInt(parts[0], 10);
      const lastExitCode = parseInt(parts[1], 10);
      return {
        loaded: true,
        pid: isNaN(pid) ? undefined : pid,
        lastExitCode: isNaN(lastExitCode) ? undefined : lastExitCode
      };
    }
    return { loaded: true };
  } catch (error) {
    return { loaded: false };
  }
}

export function installService(): void {
  // Detect if running from a packaged executable
  const isPackaged = !process.execPath.endsWith('node') && !process.execPath.endsWith('bun');
  
  const executablePath = process.execPath;
  const workingDir = isPackaged ? path.dirname(executablePath) : PROJECT_DIR;
  const logDir = path.join(os.homedir(), '.ai-notice-logs');
  
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  const logPath = path.join(logDir, 'service.log');
  const errLogPath = path.join(logDir, 'service.err.log');

  // If packaged, we run the executable directly. Otherwise we use node/bun to run the JS entry script.
  const programArguments = isPackaged 
    ? [executablePath]
    : [executablePath, path.join(PROJECT_DIR, 'dist', 'index.js')];

  const argsXml = programArguments.map(arg => `        <string>${arg}</string>`).join('\n');

  const plistContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${SERVICE_LABEL}</string>
    <key>ProgramArguments</key>
    <array>
${argsXml}
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${logPath}</string>
    <key>StandardErrorPath</key>
    <string>${errLogPath}</string>
    <key>WorkingDirectory</key>
    <string>${workingDir}</string>
</dict>
</plist>`;

  try {
    // 1. Write plist file
    const launchAgentsDir = path.dirname(PLIST_PATH);
    if (!fs.existsSync(launchAgentsDir)) {
      fs.mkdirSync(launchAgentsDir, { recursive: true });
    }
    fs.writeFileSync(PLIST_PATH, plistContent, 'utf-8');
    
    // 2. Unload first if exists
    try {
      execSync(`launchctl unload "${PLIST_PATH}" 2>/dev/null`);
    } catch (e) {}

    // 3. Load service
    execSync(`launchctl load -w "${PLIST_PATH}"`);
    console.log(`Service successfully installed and loaded to launchd at: ${PLIST_PATH}`);
  } catch (err: any) {
    console.error('Failed to install launchd service:', err.message || err);
    throw err;
  }
}

export function uninstallService(): void {
  try {
    if (fs.existsSync(PLIST_PATH)) {
      try {
        execSync(`launchctl unload "${PLIST_PATH}" 2>/dev/null`);
      } catch (e) {}
      fs.unlinkSync(PLIST_PATH);
      console.log('Service successfully uninstalled and plist removed.');
    } else {
      console.log('No plist file found. Service is already uninstalled.');
    }
  } catch (err: any) {
    console.error('Failed to uninstall service:', err.message || err);
    throw err;
  }
}

export function startService(): void {
  try {
    execSync(`launchctl start ${SERVICE_LABEL}`);
    console.log('Sent start command to launchd.');
  } catch (err: any) {
    console.error('Failed to start service:', err.message || err);
  }
}

export function stopService(): void {
  try {
    execSync(`launchctl stop ${SERVICE_LABEL}`);
    console.log('Sent stop command to launchd.');
  } catch (err: any) {
    console.error('Failed to stop service:', err.message || err);
  }
}
