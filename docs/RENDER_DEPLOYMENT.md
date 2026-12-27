# Render 24×7 Hybrid Deployment & Upgrade Guide

यह guide **Antardrishti AI Video Studio** के तीन approved upgrades का आसान roadmap देती है:

1. **Render 24×7 Hybrid Publishing Server** (`render.yaml`)
2. **Pexels Stock Media Fallback** (`src/pexels-fallback.js`) — AI image quota खत्म होने पर fallback के लिए
3. **Long Video → Reels (`openshorts`)** — भविष्य में अलग helper tool की तरह इस्तेमाल करने के लिए

---

## 1. Render 24×7 Hybrid Setup (Recommended)

- **वीडियो बनाना (AI + FFmpeg):** अपने local computer पर ही करें (जहाँ तेज़ CPU/RAM है)।
- **24×7 Publishing Queue + Calendar + Analytics:** Render पर चलाएँ ताकि laptop बंद होने पर भी **Instagram Reels** अपने तय समय पर publish हों।

### Steps
1. Render dashboard पर **New → Blueprint** चुनकर यह repository connect करें (`render.yaml` पहले से तैयार है)।
2. **Environment Variables** (`sync: false`) भरें:
   - `ADMIN_PASSWORD` *(production में अनिवार्य है; `ADMIN_SESSION_SECRET` Render खुद generate करेगा)*
   - `META_APP_ID`, `META_APP_SECRET`, `META_PAGE_ID`
   - `META_ORGANIC_REDIRECT_URI`: `https://<your-app>.onrender.com/api/meta-organic/callback`
   - `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`
   - `YOUTUBE_REDIRECT_URI`: `https://<your-app>.onrender.com/api/youtube/callback`
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_UPLOAD_PRESET`
   - Optional: `PEXELS_API_KEY` (free Pexels account से)
3. **Meta App और Google Cloud Console** में ऊपर दिए गए दोनों `https://...onrender.com/.../callback` redirect URIs जोड़ें।
4. **Sleep से बचाव (महत्वपूर्ण):**
   - **Starter plan ($7/mo):** कभी sleep नहीं होता + Persistent Disk (`/var/data`) लगा सकते हैं ताकि restart पर `data/` सुरक्षित रहे।
   - **Free plan:** 15 मिनट idle होने पर server सो जाता है — **UptimeRobot** या GitHub Actions से हर 10 मिनट पर `https://<your-app>.onrender.com/api/health` ping करें। *(Free tier में Persistent Disk नहीं मिलता, इसलिए redeploy पर `data/` reset हो सकता है — लंबी अवधि के लिए Starter Disk या Supabase DB बेहतर है।)*
5. `src/server.js` अब `DATA_DIR` और `OUTPUT_DIR` env vars को support करता है; local PC पर ये बिना सेट किए पहले जैसे ही काम करते हैं।

---

## 2. Pexels Stock Fallback (`src/pexels-fallback.js`)

`MoneyPrinterTurbo` से प्रेरित एक हल्का, सुरक्षित fallback module जोड़ा गया है।
- अगर `PEXELS_API_KEY` सेट नहीं है, तो यह साफ बता देता है (`configured: false`) और मौजूदा Cloudflare FLUX / Gemini workflow को बिल्कुल प्रभावित नहीं करता।
- Free API key लेने के लिए: `https://www.pexels.com/api/`
- Portrait (`9:16`) Reels के लिए high-res vertical photo चुनने का helper तैयार है (`fetchPexelsPortraitPhoto`).

---

## 3. Long Videos → Reels (`mutonby/openshorts`) — Future Helper

बड़े YouTube/podcast videos से viral 9:16 clips निकालने के लिए मुख्य Studio को भारी बनाने के बजाय **`mutonby/openshorts`** को अलग helper tool के रूप में चलाएँ, और तैयार clip को सीधे Studio के **Open Studio → Direct Publishing** में upload/schedule करें।

> **सुरक्षा नियम:** किसी भी `.env` secret, `data/meta-organic.json`, या `data/youtube-analytics.json` को कभी GitHub पर commit न करें।
