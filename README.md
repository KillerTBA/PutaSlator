# PutaSlator

> Multilingual Discord Bot with Live DAVE Voice Transcription ([Faster-Whisper](https://github.com/SYSTRAN/faster-whisper) + DeepL), Text Auto-Translation, [Microsoft Edge TTS](https://github.com/rany2/edge-tts), [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) AI Chat, Perchance/Cloudflare Image Gen, and Economy/Profile Cards

![Version](https://img.shields.io/badge/version-0.1.0-blue)
![Node](https://img.shields.io/badge/node-%3E%3D18-green)
![License](https://img.shields.io/badge/license-ISC-orange)

---

## Overview

**PutaSlator** (`v0.1.0`) is a Node.js ([discord.js](https://github.com/discordjs/discord.js) v14) Discord bot designed to run cleanly on a lightweight CPU VPS while offloading GPU Speech-to-Text and multi-provider LLM routing over HTTP/MQTT:

- **Live Voice Transcription & Multi-Target Translation (`/listen`)** – Joins Discord voice channels with **DAVE** E2EE support ([`@snazzah/davey`](https://github.com/Snazzah/davey) + `@discordjs/voice`), decodes per-user Opus audio ([`opusscript`](https://github.com/abalabahaha/opusscript)), resamples to `16 kHz` mono WAV, transcribes via a [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper) [FastAPI](https://github.com/fastapi/fastapi) worker (`stt_worker/stt_server.py`), translates via **DeepL**, and posts compact color-coded embeds with optional Mexican slang notes.
- **Compact Text Auto-Translation & `/translate`** – Auto-translates non-English VC/channel text into 1-line color-coded embeds (`🇪🇸→🇺🇸` / `🇺🇸→🇪🇸`), stripping custom Discord emojis so `:emoji:` names never leak into or corrupt translations.
- **Voice TTS & Music Mixing** – Speaks text messages aloud via [Microsoft Edge TTS](https://github.com/rany2/edge-tts) (`es-MX-DaliaNeural` default + `/voice` and `/myvoice` overrides) mixed over YouTube audio ([`yt-dlp`](https://github.com/yt-dlp/yt-dlp) + `pcmMixer.js`).
- **AI Chat, Live Web Search & Reactive Commands** – Mention `@PutaSlator`, reply to her, or DM her for persona-driven chat routed through [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi), live **Tavily** web search, per-user memory (`/memory`), Discord Application Emojis (`appEmojis.js`), and natural-language command execution (`@PutaSlator claim my daily`, `check my balance`, `flip a coin`, etc.).
- **AI Image Generation (`@PutaSlator create <prompt>`)** – Generates `768x768` images via **Perchance** MQTT bridge (`sir-image-full`) with automatic **Cloudflare Workers AI** FLUX fallback (`@cf/black-forest-labs/flux-1-schnell`).
- **Profiles, Dailies, Prestige & Slots** – Rendered `/profile`, `/leaderboard`, and `/degenerado` prestige cards ([`sharp`](https://github.com/lovell/sharp) + [`Puppeteer`](https://github.com/puppeteer/puppeteer)), `/daily` streaks, `/slots` animated machine, and Name Plate `/shop`.

---

## Discord Setup & Inviting the Bot

1. **Create an Application:** Go to the [Discord Developer Portal](https://discord.com/developers/applications) → **New Application**.
2. **Configure the Bot Token & Intents:**
   - Open **Bot** → **Reset Token** and copy it into `DISCORD_TOKEN` in `.env`.
   - Scroll to **Privileged Gateway Intents** and enable **Message Content Intent** (required for reading chat messages, auto-translation, TTS, `@PutaSlator` mentions, and DMs).
3. **Copy IDs:**
   - Copy your **Application ID** from **General Information** → set `CLIENT_ID` in `.env`.
   - Enable Developer Mode in Discord (**User Settings → Advanced → Developer Mode**), right-click your server → **Copy Server ID** (`GUILD_IDS`), and right-click your profile → **Copy User ID** (`OWNER_ID`).
4. **Generate the Invite Link:**
   - Go to **OAuth2 → URL Generator**.
   - Under **Scopes**, check **`bot`** and **`applications.commands`**.
   - Under **Bot Permissions**, select:
     - **Voice:** `Connect`, `Speak`, `Use Voice Activity`
     - **Text:** `View Channels`, `Send Messages`, `Send Messages in Threads`, `Embed Links`, `Attach Files`, `Read Message History`, `Use External Emojis`
     - **Moderation (if using mod commands):** `Manage Messages`, `Moderate Members`, `Kick Members`, `Ban Members`
   - Open the generated URL in your browser (template format):
     ```text
     https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=1099780066310&scope=bot%20applications.commands
     ```
   - Pick your server and click **Authorize**.
5. *(Optional)* Upload custom bot emotes in **Developer Portal → App → Emojis** (up to 2,000); PutaSlator caches and resolves them automatically on boot.

---

## How Live Voice Transcription Works (DAVE + Faster-Whisper)

Discord enforces **DAVE** (Discord Audio & Video End-to-End Encryption) on voice calls. A bot running on a low-spec VPS cannot run Whisper on CPU efficiently, so PutaSlator splits the pipeline:

```text
Discord Voice (DAVE E2EE + Opus)
  └─> @discordjs/voice + davey (decrypts DAVE voice frames)
        └─> opusscript (48 kHz stereo PCM) -> pure-JS 16 kHz mono WAV
              └─> HTTP POST -> stt_worker/stt_server.py (Faster-Whisper on GPU/host)
                    └─> DeepL API (+ 2-utterance context + Mexican slang notes)
                          └─> Compact Discord embed in VC text channel
```

### Setting Up the Whisper STT Worker (`stt_worker/`)

The included [`stt_worker/stt_server.py`](./stt_worker/stt_server.py) wraps [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper) (`large-v3-turbo`, `int8`) in a [FastAPI](https://github.com/fastapi/fastapi) server with Silero VAD filtering and anti-hallucination guards (`"gracias"`, `"thank you"`, silence priors).

1. **Install Python dependencies** (on your GPU machine or local host with Python 3.10–3.12 & CUDA):
   ```bash
   cd stt_worker
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```
   *(For CPU-only hosts, set `WHISPER_DEVICE=cpu` and use a smaller model like `WHISPER_MODEL=small` or `base`.)*

2. **Start the STT worker:**
   ```bash
   export STT_TOKEN="your_shared_secret_token"
   export WHISPER_MODEL="large-v3-turbo"
   export WHISPER_DEVICE="cuda"
   export WHISPER_COMPUTE_TYPE="int8"
   uvicorn stt_server:app --host 127.0.0.1 --port 8765
   ```
   Check health at `GET http://127.0.0.1:8765/health`.

3. **Connect your VPS bot to the GPU worker:**
   - **If bot and GPU are on different machines (recommended):** Keep port `8765` bound to `127.0.0.1` and open a reverse SSH tunnel from your GPU PC to your VPS:
     ```bash
     ssh -N -R 8765:127.0.0.1:8765 user@your-vps-ip
     ```
   - Set in the bot's `.env`:
     ```env
     STT_URL=http://127.0.0.1:8765/transcribe
     STT_TOKEN=your_shared_secret_token
     VOICE_LISTEN_USER_ID=optional_default_target_user_id
     ```
   - Configure targets live in Discord with `/listen add`, `/listen remove`, `/listen status`.

---

## Project Structure

```text
PutaSlator/
├── index.js                 # Discord bot entry point
├── deploy-commands.js       # Registers slash & context commands to guilds / DMs
├── nuke-commands.js         # Clears registered slash commands
├── package.json             # Dependencies and npm scripts (v0.1.0)
├── requirements-edge-tts.txt
├── .env.example             # Environment variable template (no keys)
│
├── stt_worker/              # FastAPI Faster-Whisper STT worker
│   ├── stt_server.py
│   └── requirements.txt
│
├── src/
│   ├── commands/            # 47 active slash & context-menu commands
│   ├── core/brain.js        # Unified LLM client (FreeLLMAPI) & bot state
│   ├── data/                # Static Mexican slang dictionary
│   ├── economy/             # Credits, daily streaks, slots, shop & nameplate renderers
│   ├── events/              # ready, messageCreate, interactionCreate, voiceStateUpdate
│   └── utils/               # voiceReceiver, autoTranslate, tts, imageGen, webSearch, appEmojis, commandReactive, renderers
│
├── knowledge/               # AI command reference & slang dictionaries
├── scripts/                 # Preflight, Edge TTS adapter & maintenance scripts
├── assets/                  # Badges, backgrounds, rank tiers, slot art & nameplates
└── docs/                    # Economy/shop specifications
```

---

## Commands Overview (47 Registered)

### Voice, Music & Live Transcription
| Command | Description |
|---------|-------------|
| `/join` / `/leave` / `/247` | Connect, disconnect, or toggle 24/7 voice stay |
| `/voice` / `/myvoice` / `/shutup` | Guild/personal Edge TTS voice settings & mute toggle |
| `/listen` | Add/remove/view live DAVE + Whisper + DeepL speakers |
| `/music` | `play`, `skip`, `stop`, `pause`, `resume`, `queue`, `nowplaying` |
| `/watch` | Launch YouTube Watch Together in VC |

### Translation, AI & Image Generation
| Command / Trigger | Description |
|-------------------|-------------|
| `/translate` / `Translate` (Context Menu) | DeepL translation with optional TTS playback |
| `/setup` | Configure auto-translation channels |
| `@PutaSlator <msg>` / Reply / DM | AI chat, Tavily web search, Portal custom emotes, & reactive commands |
| `@PutaSlator create <prompt>` | `768x768` Perchance (`sir-image-full`) / Cloudflare FLUX image gen |
| `/memory` / `/trivia` / `/avatar` | User memory inspector, trivia game, & avatar lookup |

### Profiles, Economy & Games
| Command | Description |
|---------|-------------|
| `/profile` / `/rank` / `/leaderboard` | Rendered profile & ranking cards |
| `/degenerado` | Prestige tiers & ascension (`info`, `leaderboard`, `tiers`, `compare`) |
| `/xp` / `/xpinfo` / `/xpevent` | XP progression & multiplier events |
| `/daily` / `/balance` / `/addcredits` | Daily credit claims & balances |
| `/shop` / `/buy` / `/inventory` / `/equip` | Name Plate shop & equip management |
| `/slots` / `/8ball` / `/coinflip` / `/dice` / `/poll` | Casino slots, games & polls |

### Utility & Moderation
| Command | Description |
|---------|-------------|
| `/remind` / `/reminders` / `/lod` / `/help` | Reminders, LoD countdown & command list |
| `/warn` / `/kick` / `/ban` / `/unban` / `/mute` / `/clear` | Moderation commands |
| `/stats` / `/health` / `/restart` | Diagnostics & authorized restart |

---

## Quick Start (Bot)

1. **Install dependencies:**
   ```bash
   npm install
   pip install -r requirements-edge-tts.txt
   ```
   *(Also ensure `ffmpeg` and `yt-dlp` are available if using music playback.)*

2. **Configure `.env`:**
   ```bash
   cp .env.example .env
   ```
   Fill in your keys (`DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_IDS`, `DEEPL_API_KEY`, `FREELLMAPI_*`, `TAVILY_API_KEY`, `CLOUDFLARE_*` / `PERCHANCE_*`, `STT_URL` / `STT_TOKEN`). Never commit `.env`, `data/`, or logs.

3. **Deploy commands & start:**
   ```bash
   npm run deploy
   npm start
   ```

---

## Credits & Open-Source Projects Used

| Project | Role in PutaSlator |
|---------|--------------------|
| [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) | Unified OpenAI-compatible AI router with multi-provider failover |
| [edge-tts](https://github.com/rany2/edge-tts) | Microsoft Edge Read Aloud neural Text-to-Speech |
| [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper) | CTranslate2-accelerated Whisper Speech-to-Text (`stt_worker`) |
| [davey](https://github.com/Snazzah/davey) | Discord DAVE (E2EE) voice frame encryption & decryption |
| [discord.js](https://github.com/discordjs/discord.js) | Discord API & `@discordjs/voice` gateway wrapper |
| [opusscript](https://github.com/abalabahaha/opusscript) | Opus audio decoder/encoder for voice streams |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | YouTube audio extraction for `/music` |
| [FastAPI](https://github.com/fastapi/fastapi) | HTTP server for the Faster-Whisper STT worker |
| [sharp](https://github.com/lovell/sharp) & [Puppeteer](https://github.com/puppeteer/puppeteer) | Profile, leaderboard, shop, and nameplate card rendering |
| DeepL, Tavily, Perchance & Cloudflare Workers AI | Text/voice translation, web search, and image generation APIs |

## License

ISC License
