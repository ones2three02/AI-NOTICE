document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements - Configuration Form
  const configForm = document.getElementById('config-form');
  const configPort = document.getElementById('config-port');
  const configDelay = document.getElementById('config-delay');
  const templateTitle = document.getElementById('template-title');
  const templateBody = document.getElementById('template-body');
  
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

  // Service Info & Controls
  const serviceBadge = document.getElementById('service-badge');
  const serviceLoaded = document.getElementById('service-loaded');
  const servicePid = document.getElementById('service-pid');
  const btnInstall = document.getElementById('btn-install');
  const btnUninstall = document.getElementById('btn-uninstall');
  const btnStart = document.getElementById('btn-start');
  const btnStop = document.getElementById('btn-stop');
  const btnSaveConfig = document.getElementById('btn-save-config');
  const btnTestPush = document.getElementById('btn-test-push');

  // Interactive Tab Switching
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabPanels.forEach(p => p.classList.remove('active'));
      
      btn.classList.add('active');
      const targetTab = btn.getAttribute('data-tab');
      document.getElementById(targetTab).classList.add('active');
    });
  });

  // Terminal Controls
  const terminalOutput = document.getElementById('terminal-output');
  const logConnectionStatus = document.getElementById('log-connection-status');
  const toast = document.getElementById('toast');
  const logFilterLevel = document.getElementById('log-filter-level');
  const logSearchInput = document.getElementById('log-search-input');
  const btnLockScroll = document.getElementById('btn-lock-scroll');
  const btnClearLog = document.getElementById('btn-clear-log');

  let autoScroll = true;

  // Show dynamic toast notifications
  const showToast = (message, duration = 3000) => {
    toast.textContent = message;
    toast.classList.remove('hidden');
    setTimeout(() => {
      toast.classList.add('hidden');
    }, duration);
  };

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
    toggle(); // Initial state
  };

  setupToggleFields(chanBarkEnabled, chanBarkUrl.closest('.channel-fields'));
  setupToggleFields(chanPushdeerEnabled, chanPushdeerKey.closest('.channel-fields'));
  setupToggleFields(chanServerchanEnabled, chanServerchanKey.closest('.channel-fields'));
  setupToggleFields(chanWebhookEnabled, chanWebhookUrl.closest('.channel-fields'));

  const isTauri = typeof window !== 'undefined' && !!window.__TAURI__;

  // 1. Fetch & Load Configuration
  const loadConfiguration = async () => {
    try {
      let config;
      if (isTauri) {
        config = await window.__TAURI__.core.invoke('get_config');
      } else {
        const response = await fetch('/api/config');
        if (!response.ok) throw new Error('读取配置失败');
        config = await response.json();
      }

      configPort.value = config.port || 3344;
      configDelay.value = config.delayMs || 1500;
      templateTitle.value = config.templates?.titleTemplate || '';
      templateBody.value = config.templates?.bodyTemplate || '';

      // Channels
      chanBarkEnabled.checked = config.channels?.bark?.enabled || false;
      chanBarkEnabled.dispatchEvent(new Event('change'));
      chanBarkUrl.value = config.channels?.bark?.url || '';

      chanPushdeerEnabled.checked = config.channels?.pushdeer?.enabled || false;
      chanPushdeerEnabled.dispatchEvent(new Event('change'));
      chanPushdeerKey.value = config.channels?.pushdeer?.key || '';

      chanServerchanEnabled.checked = config.channels?.serverchan?.enabled || false;
      chanServerchanEnabled.dispatchEvent(new Event('change'));
      chanServerchanKey.value = config.channels?.serverchan?.key || '';

      chanWebhookEnabled.checked = config.channels?.webhook?.enabled || false;
      chanWebhookEnabled.dispatchEvent(new Event('change'));
      chanWebhookUrl.value = config.channels?.webhook?.url || '';
      chanWebhookMethod.value = config.channels?.webhook?.method || 'POST';

    } catch (err) {
      console.error(err);
      showToast('获取配置出错，请重试');
    }
  };

  // 2. Save Configuration
  configForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const config = {
      port: parseInt(configPort.value, 10),
      delayMs: parseInt(configDelay.value, 10),
      templates: {
        titleTemplate: templateTitle.value.trim(),
        bodyTemplate: templateBody.value.trim()
      },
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
      if (isTauri) {
        await window.__TAURI__.core.invoke('save_config', { config });
        showToast('配置保存成功');
      } else {
        const response = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(config)
        });
        
        if (response.ok) {
          showToast('配置保存成功');
        } else {
          const err = await response.json();
          showToast(`保存失败: ${err.error || '未知错误'}`);
        }
      }
    } catch (err) {
      showToast('保存配置失败，请检查网络');
    }
  });

  // 3. Test push notification
  btnTestPush.addEventListener('click', async () => {
    try {
      showToast('正在发送模板测试推送...');
      let results;
      if (isTauri) {
        results = await window.__TAURI__.core.invoke('send_test_push');
      } else {
        const response = await fetch('/api/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        const res = await response.json();
        if (res.success) {
          results = res.results;
        } else {
          showToast(`测试推送发送失败: ${res.error || '未知错误'}`);
          return;
        }
      }

      const failedChannels = results.filter(r => !r.success);
      if (failedChannels.length > 0) {
        const names = failedChannels.map(c => c.channel).join(', ');
        showToast(`通道 ${names} 发送失败，请检查配置`);
      } else {
        showToast('测试推送发送完成，请查看手机');
      }
    } catch (err) {
      showToast('发送失败，请检查网络连接');
    }
  });

  // 4. Update Service daemon state cards
  const updateServiceStatus = async () => {
    try {
      let s;
      if (isTauri) {
        s = await window.__TAURI__.core.invoke('get_status');
      } else {
        const response = await fetch('/api/status');
        if (!response.ok) throw new Error();
        const status = await response.json();
        s = status.service;
      }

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
      let success = false;
      let errorMsg = '未知错误';
      if (isTauri) {
        let cmd = '';
        if (endpoint.endsWith('install')) cmd = 'install_service';
        else if (endpoint.endsWith('uninstall')) cmd = 'uninstall_service';
        else if (endpoint.endsWith('start')) cmd = 'start_service';
        else if (endpoint.endsWith('stop')) cmd = 'stop_service';
        
        await window.__TAURI__.core.invoke(cmd);
        success = true;
      } else {
        const response = await fetch(endpoint, { method: 'POST' });
        const res = await response.json();
        success = res.success;
        errorMsg = res.error;
      }

      if (success) {
        showToast(successMessage);
        await updateServiceStatus();
      } else {
        showToast(`操作失败: ${errorMsg}`);
      }
    } catch (err) {
      showToast('请求失败，请检查服务状态');
    }
  };

  btnInstall.addEventListener('click', () => triggerServiceAction('/api/service/install', '服务安装并载入成功'));
  btnUninstall.addEventListener('click', () => triggerServiceAction('/api/service/uninstall', '服务卸载成功'));
  btnStart.addEventListener('click', () => triggerServiceAction('/api/service/start', '服务启动命令已发送'));
  btnStop.addEventListener('click', () => triggerServiceAction('/api/service/stop', '服务停止命令已发送'));

  // 5. Connect to Server-Sent Events (SSE) or Tauri events for Realtime Log output
  const connectSSE = () => {
    if (isTauri) {
      logConnectionStatus.textContent = '服务已联通 (Tauri)';
      const dot = logConnectionStatus.closest('.log-status').querySelector('.pulse-dot');
      dot.style.backgroundColor = 'var(--accent-green-text)';
      dot.style.boxShadow = 'none';

      window.__TAURI__.event.listen('ui-event', (event) => {
        try {
          const payload = event.payload;
          appendLogLine(payload);
        } catch (err) {
          console.error('Failed to parse Tauri event payload:', err);
        }
      });
      return;
    }

    const eventSource = new EventSource('/api/events');
    
    eventSource.onopen = () => {
      logConnectionStatus.textContent = '服务已联通';
      const dot = logConnectionStatus.closest('.log-status').querySelector('.pulse-dot');
      dot.style.backgroundColor = 'var(--accent-green-text)';
      dot.style.boxShadow = 'none';
    };

    eventSource.onerror = () => {
      logConnectionStatus.textContent = '连接断开，正在尝试重连...';
      const dot = logConnectionStatus.closest('.log-status').querySelector('.pulse-dot');
      dot.style.backgroundColor = 'var(--accent-red-text)';
      dot.style.boxShadow = 'none';
      eventSource.close();
      setTimeout(connectSSE, 3000);
    };

    eventSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        appendLogLine(payload);
      } catch (err) {
        console.error('Failed to parse SSE payload:', err);
      }
    };
  };

  const appendLogLine = (payload) => {
    const div = document.createElement('div');
    div.classList.add('log-line');

    const dateStr = new Date(payload.timestamp).toLocaleTimeString();

    if (payload.type === 'log') {
      const level = payload.data?.level || 'info';
      div.classList.add(`${level}-line`);
      div.setAttribute('data-level', level.toUpperCase());
      div.textContent = `[${dateStr}] [${level.toUpperCase()}] ${payload.message}`;
    } else if (payload.type === 'push_sent') {
      div.classList.add('push-line');
      div.setAttribute('data-level', 'PUSH');
      div.textContent = `[${dateStr}] [手机推送已发送] ${payload.message}`;
    } else {
      div.classList.add('info-line');
      div.setAttribute('data-level', 'INFO');
      div.textContent = `[${dateStr}] ${payload.message}`;
    }

    // Apply filters dynamically on arrival
    const filterVal = logFilterLevel.value;
    const searchVal = logSearchInput.value.toLowerCase().trim();
    
    const elLevel = div.getAttribute('data-level');
    const elText = div.textContent.toLowerCase();
    
    const matchesLevel = (filterVal === 'ALL' || elLevel === filterVal);
    const matchesSearch = (!searchVal || elText.includes(searchVal));

    if (!matchesLevel || !matchesSearch) {
      div.classList.add('hidden');
    }

    terminalOutput.appendChild(div);
    
    // Limit total output logs stored in browser memory
    while (terminalOutput.children.length > 300) {
      terminalOutput.removeChild(terminalOutput.firstChild);
    }
    
    // Scroll to bottom if lock scrolling is disabled (active-btn)
    if (autoScroll) {
      terminalOutput.scrollTop = terminalOutput.scrollHeight;
    }
  };

  // Logs Advanced Interactive Filters
  const applyLogsFilters = () => {
    const filterVal = logFilterLevel.value;
    const searchVal = logSearchInput.value.toLowerCase().trim();
    
    Array.from(terminalOutput.children).forEach(el => {
      const elLevel = el.getAttribute('data-level');
      const elText = el.textContent.toLowerCase();
      
      const isSystemLog = el.classList.contains('system-line');
      const matchesLevel = (filterVal === 'ALL' || elLevel === filterVal || isSystemLog);
      const matchesSearch = (!searchVal || elText.includes(searchVal) || isSystemLog);
      
      if (matchesLevel && matchesSearch) {
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    });

    if (autoScroll) {
      terminalOutput.scrollTop = terminalOutput.scrollHeight;
    }
  };

  logFilterLevel.addEventListener('change', applyLogsFilters);
  logSearchInput.addEventListener('input', applyLogsFilters);

  // Clear log screen
  btnClearLog.addEventListener('click', () => {
    terminalOutput.innerHTML = '<div class="log-line system-line">[SYSTEM] 运行日志终端已清空.</div>';
  });

  // Lock/Unlock scroll
  btnLockScroll.addEventListener('click', () => {
    autoScroll = !autoScroll;
    if (autoScroll) {
      btnLockScroll.classList.add('active-btn');
      btnLockScroll.querySelector('.btn-icon svg').style.transform = 'none';
      terminalOutput.scrollTop = terminalOutput.scrollHeight;
    } else {
      btnLockScroll.classList.remove('active-btn');
      btnLockScroll.querySelector('.btn-icon svg').style.transform = 'rotate(180deg)';
    }
  });

  // Initial Bootstrapping
  loadConfiguration();
  updateServiceStatus();
  connectSSE();
  
  // Periodically refresh status
  setInterval(updateServiceStatus, 5000);
});
