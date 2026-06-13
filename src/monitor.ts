import fs from 'fs';
import { execSync } from 'child_process';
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
  private dbPendingSteps = new Map<string, { timer: NodeJS.Timeout; stepType: number; permLen: number }>();
  private dbCheckInterval: NodeJS.Timeout | null = null;
  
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

    // Check DB status every 500ms
    this.dbCheckInterval = setInterval(() => {
      this.checkDbStatus();
    }, 500);
  }

  public stop(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
    }
    if (this.dbCheckInterval) {
      clearInterval(this.dbCheckInterval);
    }
    this.stopWatcher();
    this.pendingSteps.forEach(item => clearTimeout(item.timer));
    this.pendingSteps.clear();
    
    this.dbPendingSteps.forEach(item => clearTimeout(item.timer));
    this.dbPendingSteps.clear();
    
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
        .filter(f => f.endsWith('.pb') || f.endsWith('.db'))
        .map(f => {
          const filePath = path.join(convDir, f);
          const stat = fs.statSync(filePath);
          return {
            id: f.replace(/\.(pb|db)$/, ''),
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
    const config = loadConfig();
    const step = log.step_index;
    const tools = log.tool_calls || [];
    
    const toolNames = tools.map(t => t.name).join(', ');
    
    let details = '无详细工具调用';
    if (tools.length > 0) {
      details = tools.map(t => {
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
    }

    const time = new Date().toLocaleString('zh-CN', { hour12: false });
    const session = this.activeConvoId || '未知会话';
    const source = '日志流监听';
    const hasQuestion = tools.some(t => t.name === 'ask_question');
    const status = hasQuestion ? '等待回答提问' : '等待授权批准';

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

  private checkDbStatus(): void {
    const convDir = path.join(AG_DIR, 'conversations');
    if (!fs.existsSync(convDir)) return;

    try {
      const files = fs.readdirSync(convDir)
        .filter(f => f.endsWith('.db'));

      for (const file of files) {
        const convoId = file.replace(/\.db$/, '');
        const dbFile = path.join(convDir, file);

        // Limit scanning to databases modified in the last 2 hours
        const stat = fs.statSync(dbFile);
        const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
        if (stat.mtime.getTime() < twoHoursAgo) {
          continue;
        }

        this.checkSingleDbStatus(convoId, dbFile);
      }
    } catch (err: any) {
      this.log(`Error in checkDbStatus scanning directory: ${err.message || err}`, 'error');
    }
  }

  private checkSingleDbStatus(convoId: string, dbFile: string): void {
    try {
      const cmd = `/usr/bin/sqlite3 "${dbFile}" "SELECT idx, step_type, status, LENGTH(permissions) FROM steps ORDER BY idx DESC LIMIT 1;"`;
      const output = execSync(cmd, { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
      if (!output) return;

      const [idxStr, stepTypeStr, statusStr, permLenStr] = output.split('|');
      const idx = parseInt(idxStr, 10);
      const stepType = parseInt(stepTypeStr, 10);
      const status = parseInt(statusStr, 10);
      const permLen = permLenStr ? parseInt(permLenStr, 10) : 0;

      const isPendingPermission = (status === 2 && permLen > 0);
      const isPendingInteractive = (status === 9 && stepType !== 15);
      const isConfirmationRequired = isPendingPermission || isPendingInteractive;

      const mapKey = `${convoId}_${idx}`;

      if (isConfirmationRequired) {
        if (!this.dbPendingSteps.has(mapKey)) {
          this.log(`[DB Scan] Detected pending step ${idx} in Convo ${convoId} (Type ${stepType}, Status ${status}, PermLen ${permLen}). Setting delay detector.`, 'info');
          
          const delay = loadConfig().delayMs || 1500;
          const timer = setTimeout(() => {
            if (this.dbPendingSteps.has(mapKey)) {
              this.triggerDbPush(convoId, idx, stepType, permLen);
            }
          }, delay);

          this.dbPendingSteps.set(mapKey, { timer, stepType, permLen });
        }
      } else {
        // Clear all timers for steps less than or equal to current step idx in THIS convo
        for (const [pKey, item] of this.dbPendingSteps.entries()) {
          if (pKey.startsWith(`${convoId}_`)) {
            const pIdx = parseInt(pKey.split('_')[1], 10);
            if (pIdx <= idx) {
              this.log(`[DB Scan] Step ${pIdx} completed/cancelled in Convo ${convoId} (detected at Idx ${idx}, Status ${status}). Cancelling push.`, 'info');
              clearTimeout(item.timer);
              this.dbPendingSteps.delete(pKey);
            }
          }
        }
      }
    } catch (err) {
      // Ignore random SQLite busy/locked errors
    }
  }

  private async triggerDbPush(convoId: string, idx: number, stepType: number, permLen: number): Promise<void> {
    const config = loadConfig();
    const titleTemplate = config.templates?.titleTemplate || 'Antigravity 需要您的确认';
    const bodyTemplate = config.templates?.bodyTemplate || '在第 {step} 步卡住了，等待您的确认授权。详情如下：\n{details}';

    let details = '正在请求敏感工具或交互确认，请到电脑前查看并授权。';
    let toolName = '交互确认';
    if (stepType === 138) {
      details = '卡在 [提问] 界面，等待您的选择或回答。';
      toolName = '提问';
    } else if (stepType === 21) {
      details = '正在请求执行敏感终端命令，等待您的二次确认。';
      toolName = '命令执行';
    } else if (stepType === 31) {
      details = '正在请求访问外部网络 URL，等待您的授权确认。';
      toolName = '网络请求';
    } else if (permLen > 0) {
      details = '正在请求执行敏感命令或文件写入权限，等待您的确认。';
      toolName = '权限请求';
    }

    const time = new Date().toLocaleString('zh-CN', { hour12: false });
    const session = convoId;
    const source = '数据库轮询';
    const status = stepType === 138 ? '等待回答提问' : '等待授权批准';

    const parseTemplate = (tmpl: string) => {
      return tmpl
        .replace(/{step}/g, String(idx))
        .replace(/{tools}/g, toolName)
        .replace(/{details}/g, details)
        .replace(/{time}/g, time)
        .replace(/{session}/g, session)
        .replace(/{source}/g, source)
        .replace(/{status}/g, status);
    };

    const title = parseTemplate(titleTemplate);
    const body = parseTemplate(bodyTemplate);

    this.log(`[DB PUSH TRIGGERED] ${title} - ${body.replace(/\n/g, ' ')}`, 'info');
    
    if (this.onEvent) {
      this.onEvent({
        type: 'push_sent',
        message: body,
        timestamp: Date.now(),
        data: { step_index: idx, stepType, permLen, convoId }
      });
    }

    const results = await sendNotification(title, body);
    this.log(`DB Push results: ${JSON.stringify(results)}`, 'info');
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
