import { AntigravityMonitor } from './monitor.js';
import { startWebServer } from './server.js';
import { installService, uninstallService, getServiceStatus, startService, stopService } from './daemon.js';

function printUsage(): void {
  console.log(`
AI-Notice — 智能体挂起手机推送通知系统

使用方法:
  npm run build           # 编译项目
  node dist/index.js      # 启动常驻监听与 Web 管理界面
  
命令行管理服务 (需要通过 npm run build 编译后执行):
  node dist/index.js install     # 一键安装服务到系统 launchd，实现开机自启
  node dist/index.js uninstall   # 从系统 launchd 卸载该服务
  node dist/index.js status      # 查看当前 launchd 服务运行状态
  node dist/index.js start       # 手动启动已安装的 launchd 服务
  node dist/index.js stop        # 手动停止已安装的 launchd 服务
`);
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (command === 'install') {
    try {
      installService();
      console.log('🎉 安装成功！您可以通过 "node dist/index.js status" 查看状态。');
    } catch (err) {
      console.error('❌ 安装服务失败。');
    }
    process.exit(0);
  }

  if (command === 'uninstall') {
    try {
      uninstallService();
      console.log('🎉 卸载成功！');
    } catch (err) {
      console.error('❌ 卸载服务失败。');
    }
    process.exit(0);
  }

  if (command === 'status') {
    const status = getServiceStatus();
    console.log('📋 服务运行状态:');
    console.log(`  是否载入: ${status.loaded ? '✅ 是' : '❌ 否'}`);
    if (status.loaded) {
      console.log(`  进程 PID: ${status.pid !== undefined ? status.pid : '未在运行'}`);
      console.log(`  上次退出状态码: ${status.lastExitCode !== undefined ? status.lastExitCode : '无'}`);
    }
    process.exit(0);
  }

  if (command === 'start') {
    startService();
    process.exit(0);
  }

  if (command === 'stop') {
    stopService();
    process.exit(0);
  }

  if (command === '--help' || command === '-h') {
    printUsage();
    process.exit(0);
  }

  // Default behavior: start the monitor daemon and web panel
  console.log('🚀 AI-Notice Starting...');
  const monitor = new AntigravityMonitor();
  monitor.start();

  // Handle graceful shutdown
  process.on('SIGTERM', () => {
    console.log('SIGTERM signal received. Cleaning up...');
    monitor.stop();
    process.exit(0);
  });

  process.on('SIGINT', () => {
    console.log('SIGINT signal received. Cleaning up...');
    monitor.stop();
    process.exit(0);
  });

  startWebServer(monitor);
}

main().catch((err) => {
  console.error('Unhandled runtime error:', err);
  process.exit(1);
});
