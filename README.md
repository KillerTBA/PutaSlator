# PutaSlator

> Multilingual Discord Bot with Live DAVE Voice Transcription (Faster-Whisper + DeepL), Text Auto-Translation, Edge TTS, AI Chat & Image Generation, and Economy/Profile Cards

![Version](https://img.shields.io/badge/version-0.1.0-blue)
![Node](https://img.shields.io/badge/node-%3E%3D18-green)
![License](https://img.shields.io/badge/license-ISC-orange)

---

## Overview

**PutaSlator** (`v0.1.0`) is a Node.js (`discord.js` v14) Discord bot designed to run cleanly on a lightweight CPU VPS while offloading GPU-heavy Speech-to-Text and LLM inference over HTTP/MQTT:

- **Live Voice Transcription & Multi-Target Translation (`/listen`)** – Joins Discord voice channels with **DAVE** E2EE support (`@discordjs/voice` + `@snazzah/davey`), decodes per-user Opus audio, resamples to `16 kHz` mono WAV, transcribes via a **Faster-Whisper** worker (`stt_worker/stt_server.py`), translates via **DeepL**, and posts compact color-coded embeds with optional Mexican slang notes.
- **Compact Text Auto-Translation & `/translate`** – Auto-translates non-English VC/channel text into 1-line color-coded embeds (`🇪🇸→🇺🇸` / `🇺🇸→🇪🇸`), stripping custom Discord emojis so `:emoji:` names never leak into or corrupt translations.
- **Voice TTS & Music Mixing** – Speaks text messages aloud via **Microsoft Edge TTS** (`es-MX-DaliaNeural` default + `/voice` and `/myvoice` overrides) mixed over YouTube audio (`pcmMixer.js`).
- **AI Chat, Live Web Search & Reactive Commands** – Mention `@PutaSlator`, reply to her, or DM her for persona-driven chat via **FreeLLMAPI** (OpenAI-compatible `/v1`), live **Tavily** web search, per-user memory (`/memory`), Discord Application Emojis (`appEmojis.js`), and natural-language command execution (`@PutaSlator claim my daily`, `check my balance`, `flip a coin`, etc.).
- **AI Image Generation (`@PutaSlator create <prompt>`)** – Generates `768x768` images via **Perchance** MQTT bridge (`sir-image-full`) with automatic **Cloudflare Workers AI** FLUX fallback (`@cf/black-forest-labs/flux-1-schnell`).
- **Profiles, Dailies, Prestige & Slots** – Canvas/Puppeteer rendered `/profile`, `/leaderboard`, `/degenerado` prestige cards, `/daily` streaks, `/slots` animated GIF/emoji machine, and Name Plate `/shop`.

---

## How Live Voice Transcription Works (DAVE + Faster-Whisper)

Discord enforces **DAVE** (Discord Audio & Video End-to-End Encryption) on voice calls. A bot running on a low-spec VPS cannot run Whisper on CPU efficiently, so PutaSlator splits the pipeline:

```text
Discord Voice (DAVE E2EE + Opus)
  └─> @discordjs/voice + @snazzah/davey (decrypts DAVE voice frames)
        └─> opusscript (48 kHz stereo PCM) -> pure-JS 16 kHz mono WAV
              └─> HTTP POST -> stt_worker/stt_server.py (Faster-Whisper on GPU/host)
                    └─> DeepL API (+ 2-utterance context + Mexican slang notes)
                          └─> Compact Discord embed in VC text channel
```

### Setting Up the Whisper STT Worker (`stt_worker/`)

The included [`stt_worker/stt_server.py`](./stt_worker/stt_server.py) wraps **Faster-Whisper** (`large-v3-turbo`, `int8`) in a **FastAPI** server with VAD filtering and anti-hallucination guards (`"gracias"`, `"thank you"`, silence priors).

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
   *(Also ensure `ffmpeg` and `yt-dlp` are installed if using music playback.)*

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

## License

ISC License
