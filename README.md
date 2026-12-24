# ClipRelay

ClipRelay automatically transforms long Medal clip URLs into clean, shareable links using medal.itzfisher.org. Simply paste a clip, get a shortened link, and share it anywhere.

## v1.0.1

- Paste HTTPS Medal clip links in one Discord channel, or use `/shorten url [alias]`.
- Six-character generated codes, custom aliases, duplicate detection and `/stats code`.
- Persistent Cloudflare D1 storage; the bot can restart without losing links.
- Accepts game-specific and /clips/ links; preserves invite and other query parameters, removing only UTM tags.
- Counts redirect GET requests, not unique people; automated previews may count. Discord's native previews are not guaranteed for redirect URLs.
- No videos are downloaded or hosted. Clip availability remains controlled by Medal. Only share clips you intend recipients to access.

## 1. Cloudflare Worker

Use Node.js 22.13+ (24 LTS recommended) and run from the repository root.

```sh
npm install
npx wrangler login
npx wrangler d1 create cliprelay
```

Replace `REPLACE_WITH_DATABASE_ID` in wrangler.toml with the ID printed by Wrangler. Generate a strong API secret (for example `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`); keep it private.

```sh
npx wrangler d1 migrations apply cliprelay --remote
npx wrangler deploy
npx wrangler secret put API_KEY
```

Enter the secret when prompted. The included custom domain configuration requires the itzfisher.org zone in your Cloudflare account and no conflicting DNS record; confirm the custom domain in the Worker dashboard. Check `https://medal.itzfisher.org/health` once TLS is ready.

## 2. Discord application

1. Create a standalone application in the [Discord Developer Portal](https://discord.com/developers/applications), named ClipRelay.
2. On the Bot page, enable Message Content Intent and generate a bot token.
3. Install it to your server with bot and applications.commands scopes, and grant View Channel, Send Messages and Read Message History in the clip channel.
4. Enable Discord developer mode to copy the server ID and designated channel ID.
5. Copy .env.example to .env and fill in the token, IDs, Worker URL and identical API secret. Optional ALLOWED_ROLE_IDS restricts both commands and automatic shortening to matching roles; if empty, all members of the configured server may use it.
6. Never share or commit the token or API secret.

## 3. LiteByte

Upload or clone this repository into a Node.js server (22.13+). Place .env in the server root. Install dependencies with `npm install --omit=dev`, then start using `npm start`. Alternatively, set LiteByte's startup file to `bot/index.js`, Git repository to `https://github.com/ItzRealFisher/ClipRelay.git`, branch to `main`, and enable Git updates on startup. The bot loads the root `.env` automatically, so no additional arguments are needed. Back up `.env` before reinstalling, since a fresh clone may replace files. Commands register to the configured guild on startup. Automatic shortening runs only in CLIP_CHANNEL_ID; slash commands work throughout that guild subject to configured roles.

## 4. Verify

Run `npm run check` and `npm test` for syntax and automated tests. In Discord, paste a Medal clip and open the returned link. Paste the same URL again to check reuse, then try /stats. Different access parameters are intentionally treated separately; an existing link keeps its original alias.

The repository contains source and configuration templates, not a deployed service or live credentials.

## Documentation

- [Cloudflare D1 commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/)
- [Discord privileged intents](https://support-dev.discord.com/hc/en-us/articles/6207308062871-What-are-Privileged-Intents)
