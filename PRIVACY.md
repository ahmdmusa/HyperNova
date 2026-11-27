# Privacy Policy

HyperNova Island is an open-source ambient productivity hub designed to run 100% locally on your personal desktop.

## 🔒 Fundamental Privacy Principles

1. **Zero Telemetry**:
   - HyperNova Island contains **no tracking codes, no user analytics, and no third-party telemetry libraries**.
   - Your computer usage, open applications, keystrokes, and clipboard history never leave your device.

2. **Local Data Persistence**:
   - All tasks, focus timer snapshots (`hypernova_timer_state`), captured ideas (`hypernova_ideas`), notification history (`notifications-history.json`), Focus Shield rules (`focus-shield.json`), temporary crash-recovery state (`deepfocus.state`), and prayer caches are stored strictly locally on your drive under `%APPDATA%/dynamic-nova/` and local application storage.
   - Deep Focus temporarily writes your local Windows proxy PAC URL (`HKCU\...\Internet Settings\AutoConfigURL`) and desktop icon state only while active, records exact prior values inside `deepfocus.state` for crash recovery, and automatically restores your exact prior state when Deep Focus ends or when HyperNova exits/restarts.
   - You retain complete ownership of your data at all times.

3. **External Network Requests**:
   - **Prayer Times**: Only coordinates/city are queried against public astronomical APIs (AlAdhan) or calculated entirely locally offline.
   - **AI Task Decomposition**: When you explicitly provide an API key and click "✨ فكك", the specific task goal is transmitted directly over HTTPS to the provider you configured (Google Gemini, OpenAI, or local Ollama). No intermediary server ever touches your request.
