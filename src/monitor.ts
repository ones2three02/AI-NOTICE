import fs from 'fs';
import path from 'path';
import { loadConfig } from './config.js';
import { sendNotification } from './notifier.js';

const AG_DIR = '/Users/croodslee/.gemini/antigravity';

interface ToolCall {
  name: string;
  args?: Record<string, any>;
}

interface LogLine {
  step_index: number;
  source: string;
  type: string;
  status?: string;
  tool_calls?: ToolCall[];
  content?: string;
}

export class AntigravityMonitor {
  private activeConvoId: string | null = null;
  private logWatcher: fs.FSWatcher | null = null;
  private lastSize = 0;
  private buffer = '';
  private pendingSteps = new Map<number, { timer: NodeJS.Timeout; logLine: LogLine }>();
  private checkInterval: NodeJS.Timeout | null = null;
  
  // Callback to push events to Web UI
  public onEvent: ((event: { type: string; message: string; timestamp: number; data?: any }) => void) | null = null;

  constructor() {}

  public start(): void {
    console.log('Antigravity Monitor starting...');
    this.scanAndSwitchConvo();
    
    // Check for conversation switches every 5 seconds
    this.checkInterval = setInterval(() => {
      this.scanAndSwitchConvo();
    }, 5000);
  }

  public stop(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
    }
    this.stopWatcher();
    this.pendingSteps.forEach(item => clearTimeout(item.timer));
    this.pendingSteps.clear();
    console.log('Antigravity Monitor stopped.');
  }

  private stopWatcher(): void {
    if (this.logWatcher) {
      this.logWatcher.close();
      this.logWatcher = null;
    }
  }

  private scanAndSwitchConvo(): void {
    const convDir = path.join(AG_DIR, 'conversations');
    if (!fs.existsSync(convDir)) {
      this.log('Conversations directory not found: ' + convDir, 'warn');
      return;
    }

    try {
      const files = fs.readdirSync(convDir)
        .filter(f => f.endsWith('.pb'))
        .map(f => {
          const filePath = path.join(convDir, f);
          const stat = fs.statSync(filePath);
          return {
            id: path.basename(f, '.pb'),
            mtime: stat.mtime
          };
        })
        .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

      if (files.length === 0) {
        return;
      }

      const latestConvoId = files[0].id;
      if (latestConvoId !== this.activeConvoId) {
        this.log(`Detected session change: ${this.activeConvoId || 'none'} -> ${latestConvoId}`, 'info');
        this.activeConvoId = latestConvoId;
        this.setupWatcherForConvo(latestConvoId);
      }
    } catch (err) {
      this.log('Error scanning conversations: ' + String(err), 'error');
    }
  }

  private setupWatcherForConvo(convoId: string): void {
    this.stopWatcher();
    this.pendingSteps.forEach(item => clearTimeout(item.timer));
    this.pendingSteps.clear();
    this.buffer = '';

    const logFile = path.join(AG_DIR, 'brain', convoId, '.system_generated', 'logs', 'transcript.jsonl');
    
    if (!fs.existsSync(logFile)) {
      this.log(`Log file does not exist yet: ${logFile}. Will wait for it.`, 'info');
      this.lastSize = 0;
      // In case it hasn't been created yet, we retry watching when size changes.
      return;
    }

    try {
      const stats = fs.statSync(logFile);
      this.lastSize = stats.size;
      this.log(`Watching log file: ${logFile} (Current size: ${this.lastSize} bytes)`, 'info');

      this.logWatcher = fs.watch(logFile, (eventType) => {
        if (eventType === 'change') {
          this.handleFileChange(logFile);
        }
      });
    } catch (err) {
      this.log(`Failed to watch log file: ${String(err)}`, 'error');
    }
  }

  private handleFileChange(logFile: string): void {
    try {
      if (!fs.existsSync(logFile)) return;
      const stats = fs.statSync(logFile);
      const newSize = stats.size;

      if (newSize < this.lastSize) {
        // File shrunk (perhaps rotated or reset)
        this.lastSize = 0;
        this.buffer = '';
      }

      if (newSize > this.lastSize) {
        const stream = fs.createReadStream(logFile, {
          start: this.lastSize,
          end: newSize
        });
        
        let chunkData = '';
        stream.on('data', (chunk) => {
          chunkData += chunk.toString();
        });

        stream.on('end', () => {
          this.buffer += chunkData;
          const lines = this.buffer.split('\n');
          // Keep the last partial line in buffer
          this.buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.trim()) {
              this.processLogLine(line);
            }
          }
          this.lastSize = newSize;
        });

        stream.on('error', (err) => {
          this.log(`Read stream error: ${String(err)}`, 'error');
        });
      }
    } catch (err) {
      this.log(`Error reading log file updates: ${String(err)}`, 'error');
    }
  }

  private processLogLine(lineText: string): void {
    try {
      const log: LogLine = JSON.parse(lineText);
      
      this.log(`Log entry parsed: Step ${log.step_index}, Type: ${log.type}`, 'debug');

      // 1. If we receive a PLANNER_RESPONSE containing tool calls
      if (log.type === 'PLANNER_RESPONSE' && log.tool_calls && log.tool_calls.length > 0) {
        const stepIndex = log.step_index;
        
        // Clear existing pending timer for safety
        if (this.pendingSteps.has(stepIndex)) {
          clearTimeout(this.pendingSteps.get(stepIndex)!.timer);
        }

        const config = loadConfig();
        const delay = config.delayMs || 1500;

        // Check if there are critical tools that require confirmation
        const requiresConfirmation = log.tool_calls.some(call => {
          // Allowed ones (no need to confirm):
          // - run_command for "npm run", "echo", "date"
          // - read_file for scratch directories
          if (call.name === 'run_command' && call.args?.CommandLine) {
            const cmd: string = String(call.args.CommandLine).replace(/['"]/g, '').trim();
            if (cmd.startsWith('npm run ') || cmd === 'echo' || cmd === 'date') {
              return false; // Auto allowed
            }
            return true;
          }
          // Custom permissions and questions 100% need confirmation
          if (call.name === 'ask_permission' || call.name === 'ask_question') {
            return true;
          }
          return false;
        });

        if (requiresConfirmation) {
          this.log(`Step ${stepIndex} contains tools requiring confirmation. Setting ${delay}ms delay detector.`, 'info');
          
          const timer = setTimeout(() => {
            if (this.pendingSteps.has(stepIndex)) {
              this.triggerPush(this.pendingSteps.get(stepIndex)!.logLine);
              this.pendingSteps.delete(stepIndex);
            }
          }, delay);

          this.pendingSteps.set(stepIndex, { timer, logLine: log });
        }
      } 
      
      // 2. If we receive any execution or user/system log, it means the bot moved past the pending state
      else if (log.type !== 'PLANNER_RESPONSE') {
        // Clear all pending steps whose index is less than or equal to current log's step_index
        for (const [sIndex, item] of this.pendingSteps.entries()) {
          if (sIndex <= log.step_index) {
            this.log(`Step ${sIndex} execution completed (detected at Step ${log.step_index} with type ${log.type}). Cancelling push.`, 'info');
            clearTimeout(item.timer);
            this.pendingSteps.delete(sIndex);
          }
        }
      }
    } catch (err) {
      // Ignore JSON parse errors for malformed lines
    }
  }

  private async triggerPush(log: LogLine): Promise<void> {
    const step = log.step_index;
    const tools = log.tool_calls || [];
    
    let title = 'Antigravity 需要您的确认';
    let body = `在第 ${step} 步卡住了，等待您的确认授权。`;

    if (tools.length > 0) {
      const details = tools.map(t => {
        if (t.name === 'run_command') {
          return `命令: ${t.args?.CommandLine || '未知'}`;
        }
        if (t.name === 'ask_question') {
          return `提问: ${t.args?.question || '有问题请回答'}`;
        }
        if (t.name === 'ask_permission') {
          return `权限请求: ${t.args?.Action || '未知'} -> ${t.args?.Target || '未知'}`;
        }
        return `工具: ${t.name}`;
      }).join('\n');
      
      body = `等待您的确认：\n${details}`;
    }

    this.log(`[PUSH TRIGGERED] ${title} - ${body.replace(/\n/g, ' ')}`, 'info');
    
    // Call UI event listener
    if (this.onEvent) {
      this.onEvent({
        type: 'push_sent',
        message: body,
        timestamp: Date.now(),
        data: log
      });
    }

    const results = await sendNotification(title, body);
    this.log(`Push results: ${JSON.stringify(results)}`, 'info');
  }

  private log(message: string, level: 'info' | 'warn' | 'error' | 'debug' = 'info'): void {
    const formatted = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${message}`;
    console.log(formatted);
    if (this.onEvent) {
      this.onEvent({
        type: 'log',
        message,
        timestamp: Date.now(),
        data: { level }
      });
    }
  }
}
