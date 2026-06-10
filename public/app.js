document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements
  const configForm = document.getElementById('config-form');
  const configPort = document.getElementById('config-port');
  const configDelay = document.getElementById('config-delay');
  
  // Channels
  const chanBarkEnabled = document.getElementById('chan-bark-enabled');
  const chanBarkUrl = document.getElementById('chan-bark-url');
  
  const chanPushdeerEnabled = document.getElementById('chan-pushdeer-enabled');
  const chanPushdeerKey = document.getElementById('chan-pushdeer-key');
  
  const chanServerchanEnabled = document.getElementById('chan-serverchan-enabled');
  const chanServerchanKey = document.getElementById('chan-serverchan-key');
  
  const chanWebhookEnabled = document.getElementById('chan-webhook-enabled');
  const chanWebhookUrl = document.getElementById('chan-webhook-url');
  const chanWebhookMethod = document.getElementById('chan-webhook-method');

  // Service Info
  const serviceBadge = document.getElementById('service-badge');
  const serviceLoaded = document.getElementById('service-loaded');
  const servicePid = document.getElementById('service-pid');
  
  const btnInstall = document.getElementById('btn-install');
  const btnUninstall = document.getElementById('btn-uninstall');
  const btnStart = document.getElementById('btn-start');
  const btnStop = document.getElementById('btn-stop');
  const btnSaveConfig = document.getElementById('btn-save-config');
  const btnTestPush = document.getElementById('btn-test-push');

  // Log Panel
  const terminalOutput = document.getElementById('terminal-output');
  const logConnectionStatus = document.getElementById('log-connection-status');
  const toast = document.getElementById('toast');

  // Interactive UI Helper for sliding field toggles
  const setupToggleFields = (checkbox, fieldsDiv) => {
    const toggle = () => {
      if (checkbox.checked) {
        fieldsDiv.classList.remove('hidden-fields');
      } else {
        fieldsDiv.classList.add('hidden-fields');
      }
    };
    checkbox.addEventListener('change', toggle);
    // Initial check
    toggle();
  };

  setupToggleFields(chanBarkEnabled, chanBarkUrl.closest('.channel-fields'));
  setupToggleFields(chanPushdeerEnabled, chanPushdeerKey.closest('.channel-fields'));
  setupToggleFields(chanServerchanEnabled, chanServerchanKey.closest('.channel-fields'));
  setupToggleFields(chanWebhookEnabled, chanWebhookUrl.closest('.channel-fields'));

  // Show dynamic toast notifications
  const showToast = (message, duration = 3000) => {
    toast.textContent = message;
    toast.classList.remove('hidden');
    setTimeout(() => {
      toast.classList.add('hidden');
    }, duration);
  };

  // 1. Fetch & Load Configuration
  const loadConfiguration = async () => {
    try {
      const response = await fetch('/api/config');
      if (!response.ok) throw new Error('读取配置失败');
      const config = await response.json();

      configPort.value = config.port || 3344;
      configDelay.value = config.delayMs || 1500;

      // Bark
      chanBarkEnabled.checked = config.channels?.bark?.enabled || false;
      chanBarkEnabled.dispatchEvent(new Event('change'));
      chanBarkUrl.value = config.channels?.bark?.url || '';

      // PushDeer
      chanPushdeerEnabled.checked = config.channels?.pushdeer?.enabled || false;
      chanPushdeerEnabled.dispatchEvent(new Event('change'));
      chanPushdeerKey.value = config.channels?.pushdeer?.key || '';

      // ServerChan
      chanServerchanEnabled.checked = config.channels?.serverchan?.enabled || false;
      chanServerchanEnabled.dispatchEvent(new Event('change'));
      chanServerchanKey.value = config.channels?.serverchan?.key || '';

      // Webhook
      chanWebhookEnabled.checked = config.channels?.webhook?.enabled || false;
      chanWebhookEnabled.dispatchEvent(new Event('change'));
      chanWebhookUrl.value = config.channels?.webhook?.url || '';
      chanWebhookMethod.value = config.channels?.webhook?.method || 'POST';

    } catch (err) {
      console.error(err);
      showToast('⚠️ 获取配置出错，请重试');
    }
  };

  // 2. Save Configuration
  configForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const config = {
      port: parseInt(configPort.value, 10),
      delayMs: parseInt(configDelay.value, 10),
      channels: {
        bark: {
          enabled: chanBarkEnabled.checked,
          url: chanBarkUrl.value.trim()
        },
        pushdeer: {
          enabled: chanPushdeerEnabled.checked,
          key: chanPushdeerKey.value.trim()
        },
        serverchan: {
          enabled: chanServerchanEnabled.checked,
          key: chanServerchanKey.value.trim()
        },
        webhook: {
          enabled: chanWebhookEnabled.checked,
          url: chanWebhookUrl.value.trim(),
          method: chanWebhookMethod.value
        }
      }
    };

    try {
      const response = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      
      if (response.ok) {
        showToast('✅ 配置保存成功');
      } else {
        const err = await response.json();
        showToast(`❌ 保存失败: ${err.error || '未知错误'}`);
      }
    } catch (err) {
      showToast('❌ 保存配置失败，请检查网络');
    }
  });

  // 3. Test push notification
  btnTestPush.addEventListener('click', async () => {
    try {
      showToast('🚀 正在发送测试推送...');
      const response = await fetch('/api/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'AI-Notice 测试推送',
          body: '看到这条消息说明您的推送配置成功了！📱✨'
        })
      });
      
      const res = await response.json();
      if (res.success) {
        const failedChannels = res.results.filter(r => !r.success);
        if (failedChannels.length > 0) {
          const names = failedChannels.map(c => c.channel).join(', ');
          showToast(`⚠️ 发送成功，但通道 ${names} 发送失败，请检查配置。`);
        } else {
          showToast('🎉 测试推送发送完成，请查看手机');
        }
      } else {
        showToast(`❌ 测试推送发送失败: ${res.error || '未知错误'}`);
      }
    } catch (err) {
      showToast('❌ 发送失败，请检查网络连接');
    }
  });

  // 4. Update Service daemon state cards
  const updateServiceStatus = async () => {
    try {
      const response = await fetch('/api/status');
      if (!response.ok) throw new Error();
      const status = await response.json();
      const s = status.service;

      if (s.loaded) {
        serviceBadge.textContent = s.pid ? '运行中' : '已载入';
        serviceBadge.className = s.pid ? 'badge badge-active' : 'badge badge-inactive';
        serviceLoaded.textContent = '已载入 (launchd)';
        servicePid.textContent = s.pid ? s.pid : '未启动';

        // Action buttons
        btnInstall.classList.add('hidden');
        btnUninstall.classList.remove('hidden');
        
        if (s.pid) {
          btnStart.classList.add('hidden');
          btnStop.classList.remove('hidden');
        } else {
          btnStart.classList.remove('hidden');
          btnStop.classList.add('hidden');
        }
      } else {
        serviceBadge.textContent = '未安装';
        serviceBadge.className = 'badge badge-inactive';
        serviceLoaded.textContent = '未安装';
        servicePid.textContent = '-';

        // Action buttons
        btnInstall.classList.remove('hidden');
        btnUninstall.classList.add('hidden');
        btnStart.classList.add('hidden');
        btnStop.classList.add('hidden');
      }
    } catch (err) {
      serviceBadge.textContent = '离线';
      serviceBadge.className = 'badge badge-inactive';
      serviceLoaded.textContent = '网络故障';
      servicePid.textContent = '-';
    }
  };

  // Helper function for service actions
  const triggerServiceAction = async (endpoint, successMessage) => {
    try {
      const response = await fetch(endpoint, { method: 'POST' });
      const res = await response.json();
      if (res.success) {
        showToast(successMessage);
        await updateServiceStatus();
      } else {
        showToast(`❌ 操作失败: ${res.error || '未知错误'}`);
      }
    } catch (err) {
      showToast('❌ 请求失败，请检查服务状态');
    }
  };

  btnInstall.addEventListener('click', () => triggerServiceAction('/api/service/install', '🎉 服务安装并载入成功！'));
  btnUninstall.addEventListener('click', () => triggerServiceAction('/api/service/uninstall', '🎉 服务卸载成功！'));
  btnStart.addEventListener('click', () => triggerServiceAction('/api/service/start', '⚡️ 服务启动命令已发送'));
  btnStop.addEventListener('click', () => triggerServiceAction('/api/service/stop', '🛑 服务停止命令已发送'));

  // 5. Connect to Server-Sent Events (SSE) for Realtime Log output
  const connectSSE = () => {
    const eventSource = new EventSource('/api/events');
    
    eventSource.onopen = () => {
      logConnectionStatus.textContent = '服务已联通';
      logConnectionStatus.closest('.log-status').querySelector('.pulse-dot').style.backgroundColor = 'var(--accent-green)';
      logConnectionStatus.closest('.log-status').querySelector('.pulse-dot').style.boxShadow = '0 0 8px var(--accent-green)';
    };

    eventSource.onerror = () => {
      logConnectionStatus.textContent = '连接断开，正在尝试重连...';
      logConnectionStatus.closest('.log-status').querySelector('.pulse-dot').style.backgroundColor = 'var(--accent-red)';
      logConnectionStatus.closest('.log-status').querySelector('.pulse-dot').style.boxShadow = '0 0 8px var(--accent-red)';
      eventSource.close();
      setTimeout(connectSSE, 3000);
    };

    eventSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        const div = document.createElement('div');
        div.classList.add('log-line');

        const dateStr = new Date(payload.timestamp).toLocaleTimeString();

        if (payload.type === 'log') {
          const level = payload.data?.level || 'info';
          div.classList.add(`${level}-line`);
          div.textContent = `[${dateStr}] [${level.toUpperCase()}] ${payload.message}`;
        } else if (payload.type === 'push_sent') {
          div.classList.add('push-line');
          div.textContent = `[${dateStr}] 🌟 [手机推送已发送] ${payload.message}`;
        } else {
          div.classList.add('info-line');
          div.textContent = `[${dateStr}] ${payload.message}`;
        }

        terminalOutput.appendChild(div);
        // Limit output history count (e.g. max 200 lines)
        while (terminalOutput.children.length > 200) {
          terminalOutput.removeChild(terminalOutput.firstChild);
        }
        
        // Auto scroll to bottom
        terminalOutput.scrollTop = terminalOutput.scrollHeight;
      } catch (err) {
        console.error('Failed to parse SSE payload:', err);
      }
    };
  };

  // Initial Bootstrapping
  loadConfiguration();
  updateServiceStatus();
  connectSSE();
  
  // Periodically refresh status
  setInterval(updateServiceStatus, 5000);
});
