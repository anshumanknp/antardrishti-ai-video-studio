# Antardrishti AI Video Studio

A separate, local-first workspace for planning and tracking Antardrishti short-video production.

## Product brief

- 30 short videos per month
- Selectable video lengths: 15, 30, 45 or 60 seconds, vertical 9:16
- Hindi-first language mix: about 90% Hindi and 10% English
- Natural Indian Hindi voice target
- Mixed format: AI presenter combined with cinematic generated visuals
- Hindi subtitles
- Manual review and approval before publishing
- Export approved MP4s for the existing Buffer workflow (Facebook, Instagram Professional and YouTube Shorts)

## Current starter scope

- Responsive dashboard with monthly target and production metrics
- Searchable and filterable production queue
- Video brief creation (topic, format, duration)
- Status tracking from brief created through review, approval and export
- Hindi-first content settings
- Mixed Presenter + Cinematic format option
- Explicit human approval workflow status
- Optional Buffer Auto-Refill for connected Facebook, Instagram and YouTube channels. It is OFF by default, uses only approved/exported jobs with a hosted public video URL and saved platform copy, and attempts at most one refill cycle per 24 hours.
- Auto-Refill reads the existing Buffer schedule before assigning dates. Incomplete Buffer pagination stops the cycle; existing scheduled posts are never edited or deleted.

## Gemini-powered script, voice and slide workflow

1. Copy `.env.example` to a local file named `.env` in the repository root.
2. Add your Google AI Studio key after `GEMINI_API_KEY=`.
3. Keep `.env` private. It is ignored by Git; never paste the key into chat or commit it.
4. Restart the local server with `npm start`.
5. Add a video brief, then select **Open Studio** in the production queue.
6. Generate the Hindi-first Devanagari script, review/edit it, choose a voice style, and generate the voice.
7. Select **Create Slide Video** to make a vertical video in the browser. Download the video and the separate Hindi SRT subtitle file.

### Voice options

The Studio provides four modes:

- **Female narrator:** one selected female voice reads the full narration.
- **Male narrator:** one selected male voice reads the full narration.
- **Duet:** Gemini turns the narration into a short two-person Hindi dialogue. The female and male speakers alternate in one TTS generation.
- **Blend:** the same narration is generated separately with the selected female and male voices, then mixed into one WAV track. This uses two TTS requests and can sound deliberately layered.

Female voice choices: Kore, Aoede, Leda, Zephyr and Gacrux. Male voice choices: Orus, Puck, Charon, Algieba and Sadaltager. The available voice names and gender labels come from Google's Gemini TTS voice list.

### Your cloned Hindi voice with VoiceStudio

The Studio can use a self-hosted [VoiceStudio](https://github.com/debpalash/VoiceStudio) server alongside Gemini TTS. Gemini remains available as the default provider.

#### Prepare the Oracle/Linux host

The project includes a separate Docker sidecar for VoiceStudio. It keeps the TTS API bound to `127.0.0.1:3900`; the port is not opened to the public internet.

1. Install Docker Engine with the Docker Compose v2 plugin on the same host that runs Antardrishti.
2. Make sure Antardrishti already has a private `.env` file. Keep its existing Gemini, Cloudflare and Buffer settings.
3. Check the server before downloading the image:

```bash
bash scripts/check-voice-studio-host.sh
```

4. Run the setup script:

```bash
bash scripts/setup-voice-studio.sh
```

The script creates a random `VOICE_STUDIO_API_KEY` in `.env` if one is not already present, sets the local VoiceStudio URL, builds a derived VoiceStudio image with `voxcpm>=2.0.3`, starts the container, and checks that the `voxcpm2` engine appears in its API model list. It never prints the key. The key is passed to VoiceStudio as `OMNIVOICE_API_KEY` and used by Antardrishti for server-to-server API calls. Restart the Antardrishti Node process after setup so it reloads the new `.env` values.

The first VoxCPM2 generation downloads its multi-GB model checkpoint. CPU inference can be slow and memory-heavy; the host check warns below 16 GiB RAM and 15 GiB free disk. Those warning values are deployment precautions, not official minimum system requirements. Keep other memory-heavy services stopped during the first model load.

**Oracle architecture warning:** the upstream VoiceStudio CPU Docker image currently publishes `linux/amd64`, not a native ARM64 CPU image. On an ARM64 Oracle instance, the setup script stops instead of silently starting an emulated container. Only proceed with emulation after accepting the performance cost:

```bash
VOICE_STUDIO_ALLOW_AMD64_EMULATION=1 bash scripts/setup-voice-studio.sh
```

An x86_64 host is the preferred CPU deployment. The upstream project documents native ARM64 only for supported NVIDIA GPU systems; Oracle Ampere ARM CPUs are not that configuration.

#### Create your cloned voice

After the container reports healthy, open VoiceStudio privately. From the server itself use `http://127.0.0.1:3900`. For access from another device, keep the port bound to loopback and use an SSH tunnel or a private Tailscale Serve connection; do not add a public firewall rule for port 3900.

For Android access without opening a public port, install Tailscale on the Linux host and your phone, sign both into the same private tailnet, then run this on the host:

```bash
tailscale serve --bg --https=8443 http://127.0.0.1:3900
tailscale serve status
```

Open the HTTPS address shown by `tailscale serve status` on the phone. VoiceStudio will ask for its server API key; read it locally on the host with `grep '^VOICE_STUDIO_API_KEY=' .env` and enter it only in the private VoiceStudio page. Do not send that value in chat or expose port 3900 in the cloud firewall.

In VoiceStudio, create a clone profile using your own clean Hindi voice recording and its matching transcript. Use another person's voice only with their clear permission. The profile is stored in the persistent Docker volume `voicestudio-data`. VoiceStudio's API should then list it from `/v1/audio/voices`.

In Antardrishti Script Studio, choose **VoiceStudio · My cloned voice**, refresh the profile list, select your clone and choose a delivery direction: Natural, Calm, Spiritual, Serious, Emotional, Energetic or Storytelling. An optional custom instruction can further guide the delivery. These are instructions to the model, not guaranteed emotion controls; listen to the Hindi sample and adjust the instructions or reference recording when needed.

The integration sends Hindi language code `hi`, accepts WAV output and uses the real audio duration in the current video renderer. VoiceStudio's speech API accepts up to 4,096 characters per request, so shorten longer narration before selecting this provider. The Studio does not silently switch to Gemini if VoiceStudio is unavailable.

To inspect the sidecar:

```bash
docker compose --env-file .env -f deploy/voicestudio-compose.yml ps
docker compose --env-file .env -f deploy/voicestudio-compose.yml logs --tail=150
```

To stop it without deleting the saved clone or model cache:

```bash
docker compose --env-file .env -f deploy/voicestudio-compose.yml down
```

The source code of VoiceStudio is licensed AGPL-3.0. Review its network-use source obligations before offering a modified VoiceStudio instance as a public service. VoxCPM2 model weights and any additional models have their own terms; check the exact model card before commercial use. Voice cloning should be limited to your own voice or recordings you are authorized to use.

### Brand logo

- Open Script Studio and go to **Brand logo**.
- Choose a PNG, JPG or WebP image up to 1.5 MB, then select **Upload / Replace Logo**.
- A transparent PNG is recommended. The logo is saved locally in the project's `outputs/` folder and reused on future videos from this Studio.
- The renderer places the logo at the top-right inside the Reels-safe area. The logo is larger than the original starter layout. Use a compact, horizontal logo with a transparent background for the cleanest result.
- Use **Remove Logo** to delete the saved logo. The logo is separate from generated AI scene art, so it stays sharp and does not get distorted by the image model.

AI scene-image prompts explicitly ask for no words, lettering, numbers, labels, scene names or logos. The video renderer adds the scene caption and brand logo after the background image is generated. Existing scene images made with older prompts may still have unwanted lettering; use **Generate Missing AI Images** once to replace them.

### Scene production plan

Each generated scene now carries a production brief alongside its Hindi dialogue and captions:

- **Shot type:** framing such as close-up, medium shot or wide shot.
- **Camera movement:** a practical move such as static, slow push-in, pan or tracking.
- **Transition:** the edit into the next scene, using a simple cut, dissolve or match cut.
- **Audio cue:** a short music or sound-effect direction that stays behind the narration.

The server validates these fields before accepting a generated script. The image prompt uses the requested shot type, and the browser renderer applies simulated push-in, pull-out, pan and tilt moves to generated stills. A dissolve/cross-fade is applied when that transition is requested; hard cuts remain immediate. These are still-image camera effects, not real camera footage or character movement. Audio cues remain production notes; this version does not generate a separate music or sound-effect track.

### Video and subtitles

The current video builder uses animated gradient title cards and generated scene artwork. It starts narration at the opening, overlays the uploaded logo, shows each scene's main subtitle and its sequential Hindi caption segments (2–3 segments per scene for 15-second videos; 3–4 for longer videos), and creates a scene-timed Hindi `.srt` file. Shot framing and supported camera moves affect the rendered image. Content, logo and progress indicator stay inside a central Reels-safe region; the video preview has an optional Instagram UI/safe-area guide. The guide is preview-only and is not exported. MP4 or WebM output depends on browser support. Caption segments are timed evenly within each scene, not word-level forced alignment.

**Rendered-video persistence:** After the browser finishes rendering, the MP4/WebM file is uploaded to the local server and saved in the project's `outputs/` folder. Its filename is recorded on the video job. Reopening Script Studio after a page refresh or server restart restores the saved video preview and makes it available for Cloudinary/Buffer publishing without rendering again. If the server cannot save the file, the Studio warns you to download it before refreshing. Changing the script, voice or scene artwork invalidates the old render so it cannot be approved and published as if it matched the new content.

The Studio uses a duration-based visual plan rather than generating a single image per scene. The current plan is 5 visual shots / 4 AI images for 15 seconds, 8 / 6 for 30 seconds, 10 / 8 for 45 seconds and 13 / 10 for 60 seconds. Extra visual shots reuse an existing scene image with a different crop and simulated camera move, so they do not trigger another image request. Only missing planned images are generated. The gallery also has a per-image regenerate action; it replaces only that selected image. The `@cf/black-forest-labs/flux-1-schnell` model creates square stills that the renderer crops to 9:16. Cloudflare's 10,000 AI Neurons/day Free allocation is shared across the account. The Studio applies a separate safety cap of 30 image requests per UTC day; this app cap is not a measurement of Cloudflare Neurons. There is no paid image-provider fallback. AI presenter footage and real generated cinematic video clips remain separate future integrations.

### One-click automation

After Cloudflare is configured, open a video job and press **Auto Create Video (Free APIs)**. The Studio runs these steps in sequence:

1. Generate a Hindi script in Devanagari if one does not exist.
2. Save the reviewed script and the selected female, male or duet voice settings.
3. Generate Hindi narration through the selected provider: Gemini TTS or your self-hosted VoiceStudio clone.
4. Generate missing scene images through Cloudflare Workers AI. Existing images are reused.
5. Render the vertical video with the voice, scene images and Hindi subtitles, then prepare the separate SRT download.

The script generator treats the selected 15/30/45/60-second length as a target and uses duration-specific narration word ranges and scene counts. After TTS, the Studio measures the actual voice duration. When a voice file exists, the renderer sets the final video length from the decoded narration duration (plus a short 0.15-second audio tail) and scales the intro, scene and outro timings to fit it. For example, a 13.8-second voice produces a video of about 14 seconds even when the selected target was 15 seconds; a slightly longer voice is also allowed to finish without being cut off. If no voice file exists, the renderer falls back to the selected duration. The automation still stops on an API or quota error and shows the failed step. It does not fall back to a paid provider. You still review the final video and decide when to publish it.

### Social media copy and Buffer queue

After a Hindi script is ready, open Script Studio and select **Generate Captions & Titles**. The Studio creates and saves separate copy for:
- Facebook caption with opening hook and hashtags
- Instagram Reel caption with opening hook and hashtags
- YouTube Shorts title and description with hashtags

Each field can be edited and copied independently. Script regeneration or Devanagari conversion clears the old social copy so it cannot accidentally be used with a different script.

#### Connect Buffer

1. In Buffer, open **Settings → API** and create a personal API key.
2. Put the key in your local `.env` file as `BUFFER_API_KEY=your_key`.
3. Keep the key private and never commit `.env` to GitHub.
4. Restart the Studio with `npm start`.
5. Open Script Studio and select **Connect / Refresh Buffer**. The app reads your Buffer organizations and connected Facebook, Instagram and YouTube channels.
6. Review the final video and all three platform-copy fields. In the main dashboard, change the job status to **Approved** only after that review.
7. In Script Studio, select **Connect / Refresh Buffer**. The first Facebook, Instagram and YouTube channel (if connected) is selected by default. Adjust the checkboxes if needed.
8. Generate the Social Media Content Pack. It contains separate Facebook and Instagram captions, a YouTube Shorts title and SEO description, hashtags, and 8–12 YouTube SEO keyword suggestions. Review the copy and approve the final video in the dashboard.
9. In the Buffer Publishing panel, choose an optional date/time for each selected channel. The time is interpreted in that Buffer channel's configured timezone. Leave a channel's date/time blank to use its next available Buffer queue slot.
10. Select **Queue / Schedule Selected Channels**. The Studio uploads the rendered video to Cloudinary automatically the first time, saves its permanent HTTPS URL to the job, and creates a separate Buffer post for each selected channel. No manual video URL or repeated upload is needed.

### Publishing Centre and Buffer sync

Open **Publishing Centre** from the dashboard navigation. It retrieves Buffer posts for the connected organizations, including status, scheduled date, sent date, channel and publishing error message. It compares Buffer post IDs with Antardrishti's local queue records and shows failed or unverified Studio attempts separately.

Each new **Queue to Selected Channels** batch is saved locally before the Buffer requests start. The Studio records an individual outcome for every channel, including failures and successful Buffer Post IDs. The latest 100 queue batches per video job are retained in the local job record.

The tracker sync reads up to 20 pages of 50 posts per organization, covering a two-year history window. Buffer keeps sent and failed posts for two years; older sent or failed posts may no longer be available from its API. If the page cap is reached, the tracker warns that the returned list is incomplete. Scheduled dates are displayed using the Buffer channel's configured timezone.

The tracker sync does not create, edit or delete posts. The Publishing Calendar shows posts by scheduled date in each channel's timezone; selecting a day filters the records below. From a post row, only a post whose Buffer status is **Scheduled** can be rescheduled or cancelled. Rescheduling uses Buffer's custom schedule mode; cancellation deletes the scheduled post from Buffer after confirmation. Published, failed and unverified posts do not expose those actions. A local post ID that is not returned in the sync is labelled **Not found in sync**, not automatically treated as deleted; verify its Buffer ID and history window before retrying to avoid duplicates.

### Buffer Auto-Refill and email alerts

Open **Publishing Centre** and enable **Auto-Refill**. Antardrishti keeps approved, exported video jobs in the local backlog. The automatic worker checks once per India calendar day; **Refill Now** forces an immediate check. For each connected Facebook, Instagram and YouTube channel, it fills as many available future daily slots as Buffer accepts, with no more than one post per channel-local date. When Buffer reports its scheduled-post limit, the remaining approved jobs stay in Antardrishti and are retried on the next daily check or when you press **Refill Now**. Existing Buffer posts are never edited or deleted by Auto-Refill.

Only jobs with an approved/exported status, a hosted public video URL and saved platform copy are eligible. The worker reads the Buffer schedule before creating posts and stops if pagination is incomplete. Keep the server running for the daily check. The dashboard shows the last run, waiting-for-slot state and email configuration.

#### Configure email alerts

Auto-Refill sends an immediate email when it encounters a new error, and a daily status email after its automatic daily check. Alerts go to `anshumanknp@gmail.com`. Email delivery uses Resend:

1. Create a Resend account and verify a sender domain you control.
2. Create an API key.
3. Add these values to the local `.env` file:

```env
RESEND_API_KEY=re_your_private_key
EMAIL_FROM=Antardrishti <alerts@your-verified-domain.example>
```

4. Restart Antardrishti. Publishing Centre should show that email alerts are configured.

The sender must be verified in Resend. Do not paste the API key into chat or commit it to GitHub. If these settings are missing, scheduling still works, but the dashboard shows that email alerts are not configured.

### One-time Cloudinary setup for automatic video hosting

Buffer's API does not accept a local MP4 upload. The Studio therefore uploads the rendered video to Cloudinary before creating Buffer posts.

1. Create or sign in to a Cloudinary account and open **Console Settings → Upload → Upload Presets**.
2. Create an upload preset and set **Signing Mode** to **Unsigned**. Give it a name such as `antardrishti_buffer_video`.
3. Restrict **Allowed formats** to `mp4,webm`, set an upload folder such as `antardrishti`, and keep uploaded videos publicly deliverable. An unsigned preset name can be used by anyone who knows it, so restrict formats and rotate the preset if it is exposed.
4. Add an **eager video transformation** that produces MP4/H.264 from WebM. Configure it to run synchronously so the MP4 URL is included in the upload response. This matters when the browser can render only WebM.
5. Add the Cloudinary **Cloud name** and unsigned **Upload preset name** to the local `.env` file:

```env
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_UPLOAD_PRESET=antardrishti_buffer_video
```

6. Save `.env` and restart the Studio with `npm start`. Select **Connect / Refresh Buffer** again. The note should confirm that Cloudinary is ready.

The cloud name and unsigned preset name are not API secrets, but the preset enables unauthenticated uploads. Do not use an unrestricted preset. Never put the Cloudinary API secret in browser code, chat or GitHub.

The dashboard gives AI caption generation up to 70 seconds, Cloudinary upload up to 3 minutes, and Buffer queue submission up to 110 seconds. Server-side Buffer calls time out after 25 seconds each. A timeout is shown as an error instead of leaving a button spinning indefinitely. For diagnosis, read the PowerShell window running `npm start`: failures are labelled `[social-copy]`, `[buffer-status]`, `[buffer-queue]` or `[buffer-queue-all]`.

The Studio keeps the Cloudinary URL with the job, so retries reuse the same hosted video. If the script, platform copy, voice or scene images change after approval, the job returns to review and the old hosted URL is cleared. Review and approve the new content before queueing again.

The server only queues a job whose status is exactly **Approved**. The Studio creates separate posts per selected channel and records each success. It blocks duplicate posting of the same video to the same channel. If one channel fails, successful channels remain queued and the result lists the failures so only those can be retried. A successful queue action means Buffer accepted the scheduled post; it does not mean the post has already published.

The Buffer API is available on Buffer Free and paid plans. Limits vary by plan and can change; see the [official rate limits](https://developers.buffer.com/guides/api-limits.html).

**YouTube SEO limitation:** Buffer's YouTube API input accepts a title and description but does not expose YouTube's separate native video-tags field. Antardrishti generates and stores 8–12 relevant keyword suggestions and includes the main search phrases naturally in the title and description. It does not claim to send native YouTube tags through Buffer. Hashtags are included in the description. See the [Buffer YouTube metadata fields](https://developers.buffer.com/types/YoutubePostMetadataInput.html).

Buffer requires public direct HTTPS media URLs that remain available until publication. Cloudinary supplies this hosted media URL. See Buffer's [media hosting guide](https://developers.buffer.com/guides/hosting-media.html).

The Buffer integration queues Reels to Facebook and Instagram and a YouTube video post with a separate title and description. YouTube is set to Public and Education category by default. The AI-generated disclosure option is enabled by default where supported. Review all scheduled posts in Buffer before their queue time.

### Configure Cloudflare free image generation

1. Create or sign in to a Cloudflare account and keep it on the Workers Free plan.
2. In the Cloudflare Dashboard, open **Workers AI** and select **Use REST API**.
3. Create a Workers AI API token using the dashboard template and copy the Account ID. The token needs Workers AI access.
4. Add these values to your local `.env` file in the project root:

```env
CLOUDFLARE_ACCOUNT_ID=your_account_id
CLOUDFLARE_API_TOKEN=your_workers_ai_token
CLOUDFLARE_IMAGE_ENABLED=true
CLOUDFLARE_IMAGE_MODEL=@cf/black-forest-labs/flux-1-schnell
CLOUDFLARE_IMAGE_STEPS=4
```

5. Save the file and restart the app with `npm start`.

Keep the token private. Do not paste it into chat or commit it to GitHub. The image button stays disabled until the account ID, token and enabled flag are present. The current FLUX.1 Schnell endpoint does not accept a portrait-size parameter, so it generates a square image that the video renderer center-crops into 9:16. The image prompt keeps the main subject in the central crop-safe area.

## API models and usage

- Script, Duet dialogue and social copy: `gemini-3.8-flash` (the server automatically tries `gemini-3.1-flash-lite` and `gemini-3.5-flash-lite` when a temporary capacity error occurs).
- Default Hindi narration: `gemini-3.1-flash-tts-preview` (Standard free tier).
- Optional cloned Hindi narration: self-hosted VoiceStudio API with the VoxCPM2 engine and a saved voice profile.
- Optional scene images: Cloudflare Workers AI `@cf/black-forest-labs/flux-1-schnell` (free allocation; requires a Cloudflare Account ID and Workers AI API token).
- Duet uses Gemini's two-speaker TTS configuration.
- Blend makes two TTS requests and mixes their PCM audio into one WAV.

TTS requests can take longer than script generation. Blend uses about twice the TTS generation requests of a single voice. Cloudflare Workers AI's Free plan currently includes 10,000 Neurons per day, shared with other Workers AI usage in the same account. The Studio applies its own safety cap of 30 image requests per UTC day and does not automatically switch to a paid image API. When the Cloudflare daily quota is exhausted, image generation stops until the quota resets. Check Cloudflare's current pricing and dashboard usage before production use. Gemini text and TTS free-tier access is also subject to quotas and can change. Do not send private client or therapy information to either API.

### Image provider and quota controls

Scene images use Cloudflare Workers AI FLUX Schnell when `CLOUDFLARE_IMAGE_ENABLED=true` and the local `.env` contains a valid Cloudflare Account ID and API token. Keep the flag set to `false` to disable image generation. The Studio does not call a paid image fallback.

The image gallery generates only missing planned assets and offers a separate **Regenerate this image** action for one selected asset. The application has its own safety cap of 30 successful image requests per UTC day. This is separate from Cloudflare's account-wide Neurons allocation and does not predict or measure Neuron consumption.

## Requirements

- Node.js 18.17 or newer

## Run on Windows

1. Open this repository folder in Command Prompt or PowerShell.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Run `npm start`.
5. Open http://localhost:3460

## Planned implementation

1. Add an AI presenter/avatar provider and support presenter shots between generated scenes.
2. Add optional AI-generated cinematic video clips after choosing a provider and checking its pricing, limits and commercial-use terms.
3. Improve subtitle timing beyond the current scene-level SRT and add optional caption styling.
4. Add reliable MP4 rendering and final export checks.
5. Keep preview, edit, regenerate and human-approval steps before publication.
6. Export approved videos for the existing Buffer workflow. Direct publishing stays out of scope until API access and permissions are confirmed.

## Content safety

Avoid claims that hypnotherapy or past-life regression can diagnose, cure, or replace medical/mental-health care. Present guided exercises accurately and encourage qualified professional support where appropriate.

## Mobile app installation

The Dashboard and Publishing Centre can be installed as a Progressive Web App (PWA) when served over HTTPS (or localhost during development). Open the Studio in Chrome on Android and use the **Install App** prompt when it appears, or choose **Add to Home screen** from the browser menu.

The service worker keeps only the public app shell available for offline opening. It deliberately does not cache API responses, generated videos, audio, images in `/outputs`, job records or other private data. Script generation, rendering, publishing and live Buffer sync still require a working server and internet connection.

## Admin login and API security

Set an administrator password and a private session secret in the local `.env` file before deploying publicly:

```env
ADMIN_PASSWORD=use-a-unique-password-at-least-12-characters
ADMIN_SESSION_SECRET=use-a-random-secret-at-least-32-characters
ADMIN_AUTH_REQUIRED=true
```

Generate a strong session secret with:

```sh
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

The dashboard and Publishing Centre show an admin login screen when authentication is enabled. The server protects every `/api` endpoint except the read-only health check and the login/session endpoints. Files under `/outputs` also require an authenticated session. State-changing API requests require a CSRF token and same-origin request checks. Login attempts are rate-limited. The session cookie is HttpOnly and SameSite=Strict; it is Secure in production.

Production mode fails closed when the admin password or session secret is missing or too short. Local development remains available without login unless `ADMIN_AUTH_REQUIRED=true` or valid admin credentials are configured. Sessions are held in server memory and expire after 12 hours; a server restart signs the user out. Use HTTPS in production and keep both values out of GitHub.

## Security

Keep API keys in a local `.env` file or deployment secrets. Never commit credentials.


## Windows laptop and private Android access

See [Windows laptop + Android access setup](docs/windows-laptop-mobile-access.md) for local FFmpeg rendering and private Tailscale access. The laptop runs the Node.js app and renderer; no Oracle VM is required.


## Meta Ads integration (local testing)

The Meta Ads page is available at `http://localhost:3460/meta-ads.html`. The integration uses server-side OAuth; access tokens are encrypted in `data/meta-ads.json` and are never sent to browser JavaScript.

1. In Meta for Developers, open the `Antardrishti Ads Manager` app and add the exact redirect URI `http://localhost:3460/api/meta/callback` under Facebook Login / OAuth client settings. Enable Client OAuth Login and Web OAuth Login if those switches are shown. If Meta rejects plain HTTP for this app, use a trusted HTTPS tunnel/domain and set the matching `META_REDIRECT_URI` in `.env`.
2. Copy the App ID and App Secret into the local `.env` file as `META_APP_ID` and `META_APP_SECRET`. Never commit or share the App Secret.
3. Generate a separate encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` and set it as `META_TOKEN_ENCRYPTION_KEY`. Keep it stable and private; changing it prevents Antardrishti from decrypting the saved Meta token.
4. Add `META_REDIRECT_URI=http://localhost:3460/api/meta/callback` and `META_API_VERSION=v27.0`, then restart the server.
5. Open `http://localhost:3460/meta-ads.html`, choose Connect Meta, and approve `ads_read` and `ads_management`.

The initial integration reads ad accounts, account-level insights and campaigns. It supports manually syncing reports and pausing/activating a campaign after an in-app confirmation. It does not create campaigns, change budgets, or run background Meta sync jobs. The Meta app must remain in Development Mode with the authorizing Facebook user assigned an app role for private testing; public use requires the relevant Meta access review. Keep the app secret and encryption key only in the local `.env` file.


## Direct organic social analytics

Open `http://localhost:3460/analytics.html`. Connect YouTube and Meta once, then use the separate manual Sync buttons. The Analytics page does not run scheduled or background analytics sync.

For YouTube, enable **YouTube Analytics API** and **YouTube Data API v3** in the Google Cloud project. Create/use an OAuth 2.0 Web Client and add this exact Authorized redirect URI:

```
http://localhost:3460/api/youtube/callback
```

Add the client values to the local `.env` file as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Set `GOOGLE_REDIRECT_URI` to the same URL. The app requests `youtube.readonly` and `yt-analytics.readonly`; Google consent is required. If the existing OAuth consent grant does not include these scopes, reconnect and approve them.

For Instagram and Facebook organic insights, add this exact Valid OAuth Redirect URI to the Meta app:

```
http://localhost:3460/api/meta-organic/callback
```

Set `META_ORGANIC_REDIRECT_URI` to the same URL. The app requests `pages_show_list`, `pages_read_engagement`, `read_insights`, `instagram_basic` and `instagram_manage_insights`. The Facebook Page must be accessible to the connecting user and the Instagram account must be a Professional account linked to that Page. Reconnect through the Analytics page to grant these additional permissions; the existing Meta Ads connection is kept separate.

OAuth tokens are encrypted and stored locally in `data/youtube-analytics.json` and `data/meta-organic.json`. Do not commit `.env`, tokens or encryption keys. Analytics snapshots are saved in `data/reel-performance.json`; syncing one platform replaces only that platform's snapshot. If a provider returns no posts or a sync fails, the previous saved snapshot is retained.

YouTube reports include available views, likes, comments, shares, watch time and average view duration. Meta media metrics vary by account, media type and API availability; unsupported metrics are shown as unavailable rather than estimated. API access may require Meta app review for users outside app roles.
