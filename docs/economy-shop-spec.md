# Economy + Name Plate Shop Spec

## Commands
- `/shop`: paged shop UI with buttons `Previous`, `Next`, `Preview`, `Buy`.
- `/buy`: direct purchase by plate id.
- `/daily`: claims daily credits with streak scaling and visual card output.
- `/balance`: shows current credit balance.
- `/inventory`: shows owned plates and equipped plate.
- `/equip`: equips an owned plate.

## Data Model
Storage: `data/economy.json` (JSON) with atomic writes + lock file.

```json
{
  "version": 1,
  "users": {
    "discord_user_id": {
      "userId": "discord_user_id",
      "credits": 1000,
      "inventory": ["np_04_aurora"],
      "equippedPlateId": "np_04_aurora",
      "daily": {
        "streak": 4,
        "lastClaimAt": "2026-03-05T15:00:00.000Z"
      },
      "voice": {
        "eligibleMinutes": 7,
        "totalRewardCredits": 550,
        "lastRewardAt": "2026-03-05T14:50:00.000Z",
        "lastEligibleAt": "2026-03-05T14:57:00.000Z"
      },
      "createdAt": "2026-03-01T12:00:00.000Z",
      "updatedAt": "2026-03-05T15:00:00.000Z"
    }
  },
  "updatedAt": "2026-03-05T15:00:00.000Z"
}
```

## Daily Reward Rules
- Base daily: Day 1 = `100`.
- Streak curve:
  - Day 1: `100`
  - Day 2: `118`
  - Day 3: `136`
  - Day 4: `154`
  - Day 5: `172`
  - Day 6: `188`
  - Day 7+: `200`
- Cooldown: 24h between claims.
- Streak grace: 48h max gap, otherwise streak resets to Day 1.

## Voice Credit Rules (anti-abuse)
- Tick interval: 1 minute.
- User eligibility:
  - In the same VC as the bot.
  - Not bot account.
  - Not deafened (`deaf`/`selfDeaf` false).
  - Not muted (`mute`/`selfMute` false).
- Channel eligibility:
  - At least 2 human users present.
  - At least 2 eligible active humans.
- Reward cadence:
  - `25 credits` every `10 eligible minutes` (per user).

## Shop Interaction Flow
- `/shop` sends embed + cached preview image.
- Buttons:
  - `Previous`: decrement page index.
  - `Next`: increment page index.
  - `Preview`: refresh current preview.
  - `Buy`: attempt purchase of current item.
- Security:
  - Only command invoker can interact.
  - Other users get ephemeral denial message.
- Expiration:
  - Collector timeout/idle (`SHOP_TIMEOUT_MS`, default `15000`).
  - On expiry: all buttons disabled, footer updated to `session expired`.

## Anti-Spam / Concurrency
- Per-user lock in `EconomyService` for purchase/equip/daily/voice updates.
- Repository write queue serializes writes.
- File lock (`economy.lock`) prevents overlap in atomic write path.
- `/shop` session has local `busy` guard to prevent duplicate buy race.

## Name Plate Catalog (10 launch items)
- `np_01_slate` — 5,000
- `np_02_ember` — 7,500
- `np_03_cobalt` — 10,500
- `np_04_aurora` — 14,000
- `np_05_titan` — 18,000
- `np_06_void` — 23,000
- `np_07_prism` — 29,000
- `np_08_onyx` — 36,000
- `np_09_nova` — 44,000
- `np_10_sovereign` — 53,000

Price reasoning:
- First plate at ~5k aligns with your requirement.
- Higher tiers increase with stronger progression pressure while still reachable from daily + voice earnings.

## Caching + Rendering
Renderer: Puppeteer (same stack as existing card renderers).

Cache:
- Directory: `data/cache/nameplates/`
- Files: `${plateId}.png`
- Manifest: `data/cache/nameplates/manifest.json`

Invalidation strategy:
- Cache key hash includes:
  - renderer version constant
  - source asset path
  - source file size
  - source mtime
- Cache regenerates only when hash changes or file missing.

Sample preview stability:
- Fixed sample card content (username/title/level).
- No remote avatar dependency (local generated avatar style).

## Assets / Paths
- Name plate source assets expected at:
  - `assets/nameplates/np_01_slate.png`
  - ...
  - `assets/nameplates/np_10_sovereign.png`
- If a plate asset is missing, renderer uses a deterministic fallback frame.
