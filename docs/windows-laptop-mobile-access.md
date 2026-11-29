# Run Antardrishti on a Windows laptop and open it on Android

This setup keeps application work and FFmpeg rendering on your Windows laptop. No Oracle VM or other cloud compute server is used.

## 1. Install the local tools

- Install Node.js 20 or newer.
- Install FFmpeg and confirm `ffmpeg -version` works in PowerShell. Add its `bin` folder to Windows PATH, or set `FFMPEG_PATH` in `.env`.
- Install the Noto Sans Devanagari font. If the font is not in the default Windows Fonts folder, set `ANTARDRISHTI_FONT_FILE` to its full path.

Example local `.env` values:

```env
PORT=3460
HOST=127.0.0.1
FFMPEG_PATH=C:/ffmpeg/bin/ffmpeg.exe
ANTARDRISHTI_FONT_FILE=C:/Windows/Fonts/NotoSansDevanagari-Regular.ttf
ANTARDRISHTI_BRAND_FONT_FILE=C:/Windows/Fonts/arial.ttf
NODE_ENV=production
ADMIN_AUTH_REQUIRED=true
ADMIN_PASSWORD=use-a-unique-password-at-least-12-characters
ADMIN_SESSION_SECRET=generate-a-random-secret-at-least-32-characters
```

Generate the session secret in PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

The Hindi subtitle and tagline use Noto Sans Devanagari. The Latin `ANTARDRISHTI` brand header uses a separate Arial font so its English letters do not render as empty boxes. If Arial is installed in the standard Windows Fonts folder, no extra setting is needed; otherwise set `ANTARDRISHTI_BRAND_FONT_FILE` to a Latin-capable font file.

Keep the real `.env` file private. Never commit it or send its values in chat.

## 2. Start the local Studio

From the repository folder:

```powershell
npm install
npm start
```

Open `http://localhost:3460` on the laptop. The app listens on loopback by default; it is not directly exposed to the Wi-Fi network.

## 3. Connect the laptop and phone with Tailscale

1. Install Tailscale on the Windows laptop and Android phone.
2. Sign both devices into the same private Tailscale account/tailnet.
3. Keep Antardrishti running on the laptop.
4. Open PowerShell on the laptop and run:

```powershell
tailscale serve --bg http://127.0.0.1:3460
tailscale serve status
```

5. Open the HTTPS address shown by `tailscale serve status` on the Android phone.
6. Sign in to Antardrishti. In Chrome, use **Add to Home screen** if you want a home-screen shortcut.

To stop sharing the Studio through Tailscale:

```powershell
tailscale serve reset
```

Do not create a public router port-forward or expose port 3460 directly. Keep access inside your private tailnet and enable Tailscale access controls if other people share that tailnet.

## 4. What runs where

- Script generation and Hindi voice: Gemini API.
- Scene images: Cloudflare Workers AI, when enabled.
- MP4 rendering and Hindi subtitle burn-in: FFmpeg on this Windows laptop.
- Video hosting: Cloudinary.
- Scheduled publishing: Buffer.

Cloudinary and Buffer are external services; they do not run the Antardrishti render worker. After a video is queued in Buffer, Buffer handles its scheduled publishing even if the laptop is later turned off.

## 5. Laptop availability

The laptop must stay powered on, awake and connected to the internet while a job is generating, rendering or uploading. Tailscale access also requires the laptop to be online. Once Buffer confirms that a post is queued, the laptop is no longer needed for that post to publish at its scheduled time.
