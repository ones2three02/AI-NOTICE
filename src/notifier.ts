import { loadConfig } from './config.js';

interface PushResult {
  channel: string;
  success: boolean;
  error?: string;
}

export async function sendNotification(title: string, body: string): Promise<PushResult[]> {
  const config = loadConfig();
  const results: PushResult[] = [];
  
  const promises = Object.entries(config.channels).map(async ([name, channelConfig]) => {
    if (!channelConfig || !channelConfig.enabled) {
      return;
    }
    
    try {
      if (name === 'bark') {
        const url = channelConfig.url || 'https://api.day.app/';
        // Bark url is typically: https://api.day.app/KEY/ or http://custom-domain/KEY/
        // We will parse the key from it or use POST
        let deviceKey = '';
        let baseUrl = 'https://api.day.app';
        
        const barkMatch = url.match(/(https?:\/\/[^\/]+)\/([^\/]+)/);
        if (barkMatch) {
          baseUrl = barkMatch[1];
          deviceKey = barkMatch[2];
        } else {
          // If only key was provided
          deviceKey = url;
        }

        const response = await fetch(`${baseUrl}/push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title,
            body: body,
            device_key: deviceKey,
            group: 'Antigravity',
            icon: 'https://raw.githubusercontent.com/ones2three02/AI-NOTICE/main/assets/icon.png', // Placeholder or custom
            sound: 'calypso'
          })
        });
        
        if (response.ok) {
          results.push({ channel: 'bark', success: true });
        } else {
          const text = await response.text();
          results.push({ channel: 'bark', success: false, error: `HTTP ${response.status}: ${text}` });
        }
      }
      
      else if (name === 'pushdeer') {
        const key = channelConfig.key;
        if (!key) throw new Error('PushDeer key is empty');
        
        const params = new URLSearchParams();
        params.append('pushkey', key);
        params.append('text', title);
        params.append('desp', body);
        params.append('type', 'markdown');
        
        const response = await fetch('https://api2.pushdeer.com/message/push', {
          method: 'POST',
          body: params
        });
        
        const json = await response.json() as any;
        if (json && json.content && json.content.result && json.content.result.length > 0) {
          results.push({ channel: 'pushdeer', success: true });
        } else {
          results.push({ channel: 'pushdeer', success: false, error: JSON.stringify(json) });
        }
      }
      
      else if (name === 'serverchan') {
        const key = channelConfig.key;
        if (!key) throw new Error('ServerChan key is empty');
        
        const params = new URLSearchParams();
        params.append('title', title);
        params.append('desp', body);
        
        const response = await fetch(`https://sctapi.ftqq.com/${key}.send`, {
          method: 'POST',
          body: params
        });
        
        const json = await response.json() as any;
        if (json && json.data && json.data.error === 'SUCCESS') {
          results.push({ channel: 'serverchan', success: true });
        } else {
          results.push({ channel: 'serverchan', success: false, error: JSON.stringify(json) });
        }
      }
      
      else if (name === 'webhook') {
        const url = channelConfig.url;
        if (!url) throw new Error('Webhook URL is empty');
        const method = channelConfig.method || 'POST';
        
        let response: Response;
        if (method === 'POST') {
          response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title,
              body,
              timestamp: Date.now()
            })
          });
        } else {
          const getUrl = new URL(url);
          getUrl.searchParams.append('title', title);
          getUrl.searchParams.append('body', body);
          response = await fetch(getUrl.toString(), { method: 'GET' });
        }
        
        if (response.ok) {
          results.push({ channel: 'webhook', success: true });
        } else {
          const text = await response.text();
          results.push({ channel: 'webhook', success: false, error: `HTTP ${response.status}: ${text}` });
        }
      }
    } catch (err: any) {
      console.error(`Error sending to channel ${name}:`, err);
      results.push({ channel: name, success: false, error: err.message || String(err) });
    }
  });

  await Promise.all(promises);
  return results;
}
