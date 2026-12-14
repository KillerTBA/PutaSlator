# PutaSlator Bot Commands Reference (47 Registered Commands)

## Voice & TTS
| Command | Description |
|---------|-------------|
| `/join` | Join your voice channel and speak chat messages via TTS |
| `/leave` | Leave the voice channel |
| `/247` | Toggle 24/7 voice connection mode |
| `/voice` | Configure server TTS voice settings (accent, gender, speed) |
| `/myvoice` | Set your personal TTS voice override |
| `/shutup` | Toggle bot TTS mute on or off |
| `/listen` | Configure live voice-to-text transcription & multi-target DeepL translation |

## Music & Watch
| Command | Description |
|---------|-------------|
| `/music play <query>` | Play YouTube audio in VC |
| `/music skip` | Skip the current track |
| `/music stop` | Stop playback and clear queue |
| `/music pause` / `/music resume` | Pause or resume playback |
| `/music queue` | View current music queue |
| `/music nowplaying` | View currently playing track |
| `/watch` | Start YouTube Watch Together in VC |

## Translation
| Command | Description |
|---------|-------------|
| `/translate <text>` | Translate text via DeepL with optional TTS speak button |
| `Translate` (Context Menu) | Right-click any message to translate it |
| `/setup` | Configure auto-translation channel settings |
| Auto-Translate | Automatically translates foreign VC/channel messages with compact replies |

## AI, Chat & Image Generation
| Command / Trigger | Description |
|-------------------|-------------|
| `@PutaSlator <message>` / Reply / DM | Unfiltered +18 AI chat, live Tavily web search, and natural-language command execution |
| `@PutaSlator create <prompt>` | Generate `768x768` images via Perchance MQTT bridge (`sir-image-full`) with Cloudflare FLUX fallback |
| `/memory` | View or manage what PutaSlator remembers about you |
| `/trivia` | Start a trivia game |
| `/avatar [@user]` | Display a user's avatar |

## Profile, XP & Prestige
| Command | Description |
|---------|-------------|
| `/profile [@user]` | View rendered profile card with level, badges, and theme |
| `/rank` | View user rankings |
| `/leaderboard` | View server or global XP leaderboard |
| `/degenerado` | Degenerado prestige tiers & ascension (`info`, `leaderboard`, `tiers`, `compare`) |
| `/xp` / `/xpinfo` / `/xpevent` | View or manage XP progression and XP multiplier events |

## Economy, Slots & Name Plates
| Command | Description |
|---------|-------------|
| `/daily` | Claim daily credits with streak bonus |
| `/balance` | Check your credit balance |
| `/addcredits` | Admin credit grant |
| `/shop` | Browse Name Plates |
| `/buy <plate>` | Purchase a Name Plate directly |
| `/inventory` | View owned Name Plates |
| `/equip <plate>` | Equip an owned Name Plate |
| `/slots` | Play the animated slot machine (`spin`, `daily`, `balance`, `leaderboard`, `paytable`) |

## Fun & Utility
| Command | Description |
|---------|-------------|
| `/8ball <question>` | Ask the magic 8-ball |
| `/coinflip` | Flip one or multiple coins |
| `/dice` | Roll dice (`NdM` support) |
| `/poll` | Create a poll |
| `/remind` / `/reminders` | Create and manage reminders |
| `/lod` | View Land of Death schedule & countdown |
| `/help` | Show command reference |

## Moderation & Admin
| Command | Description |
|---------|-------------|
| `/warn`, `/kick`, `/ban`, `/unban`, `/mute`, `/clear` | Server moderation tools |
| `/stats`, `/health`, `/restart` | Bot diagnostics, health metrics, and authorized restart |
