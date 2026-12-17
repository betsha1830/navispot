<p align="center">
  <img src="public/navispot.png" alt="NaviSpot Logo" width="200">
</p>

---

# NaviSpot

> Export Spotify playlists to your self-hosted Navidrome music server

[![Live Demo](https://img.shields.io/badge/Live%20Demo-navispot.gaga.pro.et-blue?style=flat&logo=vercel)](https://navispot.gaga.pro.et/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

---

## 🤖 AI-Assisted Development Notice

> **This project has been developed with the assistance of various Large Language Models (LLMs) for planning and writing code.** All features and functionalities have been tested to meet the project's requirements and quality standards.

---

## 📋 Table of Contents

- [✨ Features](#-features)
- [🚀 Quick Start](#-quick-start)
- [🎯 How It Works](#-how-it-works)
- [📸 Screenshots](#-screenshots)
- [⚙️ Setup](#%EF%B8%8F-setup)
- [🎵 Lidarr (optional)](#-lidarr-optional)
- [📦 Deployment](#-deployment)
- [💝 Donations](#-donations)
- [🛠️ Tech Stack](#%EF%B8%8F-tech-stack)
- [📚 Documentation](#-documentation)
- [📝 License](#-license)

---

## ✨ Features

- **🌐 Public Playlist Import** – Paste any public Spotify playlist URL to export it to Navidrome, no Spotify login required
- **🔐 Two Auth Paths** – Connect your Spotify account for personal/private exports, or skip Spotify and use only Navidrome
- **🎯 Smart Matching** – ISRC, fuzzy, and strict matching strategies
- **📊 Batch Export** – Export multiple playlists at once (mix Spotify-owned and imported in one batch)
- **🔄 Differential Exporting** – Sync only new tracks (single browser session)
- **📤 JSON Export** – Export unmatched tracks as JSON
- **⚡ Real-time Progress** – Live export tracking with match statistics
- **👁️ Export Preview** – Review matches before committing
- **🎵 Lidarr Requests (optional, self-hosted)** – Send songs that did not match in Navidrome to your Lidarr to be downloaded, after reviewing them in a dialog
- **🧹 Clear Imported** – One-click button with confirmation modal to wipe all imported playlists

---

## 🚀 Quick Start

### Path A: With Spotify (full library access)

> **Requires a Spotify Premium account** if you're using the live demo linked above, since the deployed app is in Spotify's Development mode and Premium is required to authorize it. If you're self-hosting with your own dev-mode Spotify app, any account you add to the app's allowlist will work — but the user completing the OAuth flow still needs to be on the Premium tier to authorize.

1. **Connect Spotify** – Click "Connect Spotify" and authorize the app
2. **Enter Navidrome** – Fill in your Navidrome server URL, username, and password
3. **Select & Export** – Browse your playlists, check what to export, click Export

### Path B: Without Spotify (public playlists only)

> **No Spotify Premium required** — Path B uses the server's Client Credentials flow, which works with any Spotify account (or no account at all) and is powered entirely by the app's own Spotify developer credentials. This is the path to take if you're on a free Spotify account.

1. **Enter Navidrome** – Fill in your Navidrome server URL, username, and password
2. **Click "Continue without Spotify"** on the login page
3. **Paste a public Spotify playlist URL** into the search box on the dashboard
4. **Click Import** (the green button next to the search box)
5. **Select & Export** – The imported playlist is auto-selected; click Export

> **Tip:** The search field does double duty — type text to filter, or paste a Spotify URL and the import button enables automatically.

---

## 🎯 How It Works

### Matching Strategy Chain

1. **ISRC** → Exact match via unique recording code
2. **Fuzzy** → Similarity matching (80% threshold)
3. **Strict** → Normalized exact string match

Unmatched tracks can be exported as JSON for later addition to Navidrome.

---

## 📸 Screenshots

|              Login              |             Dashboard              |                    Export Progress                    |
| :-----------------------------: | :--------------------------------: | :---------------------------------------------------: |
| ![Login](public/login-page.png) | ![Dashboard](public/dashboard.png) | ![Progress](public/dashboard-exporting-playlists.png) |
| Connect to Spotify & Navidrome  |    Browse and select playlists     |              Real-time progress tracking              |

---

## ⚙️ Setup

### Prerequisites

- Node.js 18.17+
- Spotify Developer account
- Spotify account — **Premium is only required if you want to export your own personal/private playlists.** Public playlist imports work with a free Spotify account (or no Spotify account at all — only your app's dev-mode keys are used).
- Running Navidrome instance

### Local Development

```bash
# Clone & install
git clone https://github.com/betsha1830/navispot.git
cd navispot
bun install

# Configure
cp .env.example .env.local
# Edit .env.local with your credentials

# Run
bun dev
```

> **Note:** Spotify requires HTTPS for redirect URIs. If you're developing locally, use `bun dev --experimental-https` instead of `bun dev`. This generates a self-signed cert and serves your app over HTTPS at `https://localhost:3000`. You may also need to use your local network address (e.g., `https://192.168.x.x:3000`) and add it as a redirect URI in the Spotify Developer Dashboard.

**Spotify Setup:**

1. Create app at [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Add one of the following as your Redirect URI. or to Redirect URIs. Spotify only allows the following loopback addresses: `http://127.0.0.1:PORT` or `http://[::1]:PORT`
  1. localhost: `http://127.0.0.1:3000/api/auth/callback`
  2. Remote host: `https://your-domain.com/api/auth/callback`
4. Copy Client ID & Secret to `.env.local`

---

## 🎵 Lidarr (optional)

NaviSpot can ask your own [Lidarr](https://lidarr.audio) to download songs that did not match in Navidrome. It is off unless all three variables below are set.

**Environment variables** (set them where the NaviSpot server runs, for example in `.env.local`):

```env
LIDARR_URL=http://lidarr:8686
LIDARR_API_KEY=your_lidarr_api_key
LIDARR_ACCESS_CODE=your_access_code
```

- `LIDARR_URL` is the address of Lidarr as seen from the NaviSpot server. Over plain HTTP the API key is sent unencrypted, so for any address other than loopback (`localhost`, `127.0.0.1`) use HTTPS or keep NaviSpot and Lidarr on a trusted, isolated network (such as a private Docker network).
- `LIDARR_API_KEY` is found in Lidarr under Settings → General. It stays on the server and is never sent to the browser.
- `LIDARR_ACCESS_CODE` is a secret you choose. Generate one with `openssl rand -hex 16`.

With Docker Compose, recreate the container after adding the variables to `.env.local`; a restart does not reload the environment:

```bash
docker compose up -d --force-recreate app
```

**Using it:**

1. In NaviSpot, open Settings → Lidarr and enter the access code. Choose the root folder, quality profile and metadata profile Lidarr should use, and whether requests default to the full release or just the song.
2. After matching a playlist, use the **Send to Lidarr** button next to **Download**.
3. Review each song in the dialog, which shows the release and its artist. The server looks each song up on MusicBrainz by ISRC (at most one request per second, identified by a NaviSpot User-Agent) and falls back to a text search that only accepts releases by the song's artist. When "Just this song" finds no single or EP, the dialog offers the full album instead and marks the row "fell back to album"; untick it if you do not want the album. Nothing is sent to Lidarr until you confirm in the dialog.
4. Songs that are already requested in Lidarr are reported as "already requested".

**Requirements and limits:**

- **Self-hosting is required.** The Lidarr URL and API key are read by the NaviSpot server, so the server must be able to reach your Lidarr. The public demo does not support Lidarr.
- For "Just this song" requests, Lidarr's metadata profile must include the **Single** release type for singles and the **EP** type for EPs, otherwise Lidarr will not fetch them. The dialog warns on a single when the profile excludes singles, and on an EP when it excludes EPs.
- Without an access code in the browser, or with a wrong one, the Lidarr endpoints answer 401. With the variables unset every Lidarr endpoint except status answers 404 and the Lidarr UI stays hidden.

See [docs/feature-F4-1-lidarr-integration.md](docs/feature-F4-1-lidarr-integration.md) for details.

---

## 📦 Deployment

### Docker (Recommended)

```bash
docker compose up -d
```

**Production Variables:**

```env
SPOTIFY_REDIRECT_URI=https://your-domain.com/api/auth/callback # localhost: http://127.0.0.1:3000/api/auth/callback
NEXT_PUBLIC_APP_URL=https://your-domain.com #localhost: http://127.0.0.1:3000
```

Update Spotify Dashboard with your production redirect URI.

### Live Site + Local Navidrome (Cloudflare Tunnel)

The hosted demo is served over HTTPS, and browsers block plain-HTTP requests
from HTTPS pages. A LAN address like `http://192.168.1.50:4533` will fail even
though the server is reachable from your network. Give Navidrome an HTTPS URL
instead — a tunnel does that without opening a port on your router.

**1. Install `cloudflared` on the machine running Navidrome**

```bash
# macOS
brew install cloudflared

# Windows
winget install --id Cloudflare.cloudflared

# Linux (Debian/Ubuntu)
curl -L -o cloudflared.deb \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i cloudflared.deb
```

Or use Docker, if you'd rather not install anything:

```bash
docker run --rm --network host cloudflare/cloudflared:latest \
  tunnel --url http://localhost:4533
```

**2. Start the tunnel, pointing at your Navidrome** (default port `4533`)

```bash
cloudflared tunnel --url http://localhost:4533
```

If Navidrome runs on a different machine or port, use that address instead.

**3. Copy the URL from the output**

```text
https://random-words-here.trycloudflare.com
```

**4. Open the live site and use that URL**

Go to [navispot.gaga.pro.et](https://navispot.gaga.pro.et/), enter the tunnel
URL as your server address, and log in with your normal Navidrome credentials.
Keep the tunnel command running while you use the site.

**Notes**

- The `trycloudflare.com` hostname is random and changes every time the tunnel
  restarts, so you'll need to re-enter it in NaviSpot. For a fixed address, set
  up a named Cloudflare tunnel (requires a free Cloudflare account and a domain
  you own), or use Tailscale instead: `tailscale serve --bg 4533`.
- The tunnel URL is reachable from the internet, protected only by your
  Navidrome login. Stop the tunnel when you're done.

---

## 💝 Donations

If NaviSpot helps you migrate your music library, consider supporting development:

| Coin           | Address                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------- |
| **BTC**        | `bc1q8madmx95n2ve8e7xr38d2fyldafxjg25ffeuts`                                                      |
| **ETH**        | `0xFee844879Bd716BE64580b8D2B8835ff76622671`                                                      |
| **BCH**        | `qqep38q5t9fm3kxe96pek4cr49xz3u4exsq0x9t4xe`                                                      |
| **TRX**        | `TM5evHNFfcy2WbrDbMpUMZdKotZw958WcG`                                                              |
| **SOL**        | `9tXhy1xhs1MkXVonNkozwxwYHHwH4iifjrFakeY5wS55`                                                    |
| **XNO (NANO)** | `nano_371m8ijecct9csm18eubojmfkf7rt1bxq4frs43bo5ybmsbpwxyywhqz9wh3`                               |
| **POL**        | `0xFee844879Bd716BE64580b8D2B8835ff76622671`                                                      |
| **LTC**        | `ltc1qaf5an5qultyw47xjees3d7uwnext2rszg93njj`                                                     |
| **XMR**        | `84euv4YWNe4WGBm8hrPWKV8PSQpGvRzsFB9jyWhSCs45Z13mfU8qAyARaiqjc9CPCcSspyprd4Qv1KfbSVaHwxH9HRNmTjC` |

**[❤️ Support on Patreon](https://www.patreon.com/667702/join)** · **[❤️ Support on Patreon with one-time donation](https://www.patreon.com/posts/one-time-support-153508783?utm_medium=clipboard_copy&utm_source=copyLink&utm_campaign=postshare_creator&utm_content=join_link)**

Your support helps maintain and improve this open-source project! 🙏

---

## 🐛 Bug Reports & Feature Requests

Found a bug or have a feature idea? We welcome your feedback!

### Reporting Bugs 🐞

Please [open an issue](../../issues/new?labels=bug) and include:

- **Error messages** (screenshots or console logs)
- **Spotify account type** (Free or Premium)
- **Navidrome setup** (Local or Remote server)
- **Browser** you're using to access NaviSpot
- **Steps to reproduce** the issue
- **Expected vs actual behavior**

### Requesting Features ✨

Please [open an issue](../../issues/new?labels=enhancement) and include:

- **Feature description** – What you'd like to see
- **Use case** – Why this would be helpful
- **Any examples** from other apps (if applicable)

We appreciate detailed reports that help us improve NaviSpot for everyone!

---

## 🛠️ Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **APIs:** Spotify Web API (User Auth + Client Credentials), Navidrome Subsonic API
- **HTTP (server-side):** Node's built-in `https` module for the public-client flow (bypasses `undici` connection timeouts that some environments hit with `fetch`)

### Spotify App Configuration Notes

- The app only requests three scopes: `playlist-read-private`, `playlist-read-collaborative`, `user-library-read`. No write scopes.
- In **Development Mode**, only the app owner and explicitly added users can complete the OAuth flow. The Client Credentials flow (used for public playlist imports) has no such restriction — your dev-mode keys are enough.
- The public-client server route caches the Client Credentials token in memory for its full 1-hour lifetime, so repeated imports of public playlists don't re-authenticate.

---

## 📚 Documentation

Feature docs available in `docs/`:

| Phase  | Features                                          |
| ------ | ------------------------------------------------- |
| **F1** | Setup, OAuth, API Clients, Auth                   |
| **F2** | Matching (ISRC, Fuzzy, Strict), Export, Favorites |
| **F3** | UI Components, Dashboard, Progress Tracking       |
| **F4** | Lidarr integration (optional)                     |

See [full feature index](docs/) for details.

---

## 👥 Contributors

We appreciate all contributions to NaviSpot!

<a href="https://github.com/FaKiieZ"><img src="https://github.com/FaKiieZ.png" width="50" height="50" alt="FaKiieZ" style="border-radius: 50%; margin: 5px;"></a>
<a href="https://github.com/WB2024"><img src="https://github.com/WB2024.png" width="50" height="50" alt="WB2024" style="border-radius: 50%; margin: 5px;"></a>
<a href="https://github.com/drunkrhin0"><img src="https://github.com/drunkrhin0.png" width="50" height="50" alt="drunkrhin0" style="border-radius: 50%; margin: 5px;"></a>

Want to contribute? Check out our [issue tracker](../../issues) for ways to help!

---

## 📝 License

MIT License – Open Source

Copyright (c) 2026 NaviSpot

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
