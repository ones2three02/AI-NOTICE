# AI-Notice 🔔 — 智能体挂起手机推送通知系统

这是一个为 **Codex Antigravity**（Gemini 智能体）设计的挂起状态手机推送通知系统。当 Antigravity 在您的 Mac 本地执行敏感命令、修改配置或提问需要您授权确认而导致挂起时，该系统能够第一时间向您的手机推送消息，让您即使玩手机、不盯着电脑时也能实时收到通知并前往处理。

<p align="center">
  <img src="https://raw.githubusercontent.com/ones2three02/AI-NOTICE/main/assets/icon.png" width="120" height="120" alt="AI-Notice Logo">
</p>

---

## 🌟 核心功能

*   **智能挂起检测**：无需对 Antigravity 官方客户端进行任何侵入修改，通过监听本地 `transcript.jsonl` 日志及 **1.5秒延迟双重检测算法**，实现 100% 准确的挂起拦截识别（自动排除免确认命令）。
*   **多渠道手机推送**：
    *   **Bark (iOS)**：苹果平台最快、体验最佳的推送通道，免费且支持自定义声音与跳转。
    *   **PushDeer (iOS/Android)**：支持微信、快应用或 App 接收，全平台通用。
    *   **Server酱 (微信推送)**：直接推送到微信，非常省心。
    *   **自定义 Webhook**：支持 GET/POST 方式向任意第三方 API 发起回调。
*   **企业级后台守护服务 (LaunchAgent)**：支持一键将监听引擎安装为 Mac 系统的 LaunchAgent 服务，随系统开机自启，后台静默运行且具备崩溃自拉起 (KeepAlive)。
*   **玻璃拟态暗黑控制面板**：内置了极其炫酷、极客感满满的暗黑毛玻璃 Web 管理端，提供配置参数保存、推送测试、LaunchAgent 一键安装/启停以及**实时控制台日志与推送脉冲流 (SSE 技术)**。

---

## 🛠 快速开始

### 1. 克隆与安装依赖

在项目目录下执行：

```bash
# 安装依赖
npm install

# 编译 TypeScript 代码
npm run build
```

### 2. 启动本地控制台

您可以在开发模式直接启动服务：

```bash
# 启动本地 Web 控制台与监听引擎
npm run start
```
服务启动后，在浏览器中打开：**`http://localhost:3344`**。

在极其精美的玻璃态网页中，您可以：
1.  开启您的推送通道（例如 Bark），并填入您的 Push Token。
2.  点击 **“发送测试消息”**，测试手机是否成功收到推送。
3.  点击 **“保存配置”**。
4.  点击 **“安装并启动开机自启”**，让该服务在 Mac 后台长驻。

---

## 💻 命令行管理 (CLI)

除了通过 Web UI 交互外，AI-Notice 还提供了功能完整的 CLI 命令：

```bash
# 查看帮助
node dist/index.js -h

# 一键安装为系统开机自启服务 (LaunchAgent)
node dist/index.js install

# 从系统卸载服务
node dist/index.js uninstall

# 查看后台运行状态 (是否载入、PID 等)
node dist/index.js status

# 启动服务
node dist/index.js start

# 停止服务
node dist/index.js stop
```

---

## 💡 状态判定设计原理

因为 Antigravity 本身没有提供钩子，我们在外部采用了**延迟双重检测算法**：
1.  **PLANNER_RESPONSE 监测**：实时监听 `transcript.jsonl` 的尾部追加。当发现有 `PLANNER_RESPONSE` 且含有需要授权的工具（非 `npm run`、`echo`、`date` 等白名单命令）时，立刻将当前步骤登记为“待确认”。
2.  **双重判定定时器**：系统会对此步骤启动一个 1.5 秒（可配置）的定时器。如果在该时间内，日志没有追加其对应的 `RUN_COMMAND` / `WRITE_FILE` 成功执行状态，说明该操作已被官方拦截卡在 Approve/Reject 弹窗。
3.  **消息推送**：定时器触发，提取具体需要确认的动作细节（如：`命令: git push`），直接调用网络接口推送至手机。
4.  **自动清除**：若 1.5 秒内系统前进了（记录了执行结果），则在毫秒级自动清除定时器，避免误推。
