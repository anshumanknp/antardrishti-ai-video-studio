# Antardrishti Digital Twin Presenter — Free Kaggle MuseTalk 1.5 Guide

Generate lip-synced vertical **9:16 Reels / YouTube Shorts** using **your own face** and **cloned Hindi voice (`.wav`)** at **$0 cost** on Kaggle's free **NVIDIA T4 (16 GB VRAM, up to 30 GPU hours/week, phone-verified, no credit card)**.

> **Consent Rule:** Only use recordings of your own face and voice with your explicit consent recorded in Studio (`data/presenter-consent.json`). Never upload third-party likenesses or unconsented voices.

---

## Step 1 — Record One Reusable 9:16 Base Video (Once)

1. Record a **25–45 second silent 9:16 vertical video (`1080x1920`)** of yourself looking calmly into the camera with natural blinks, gentle posture breathing, and clean room lighting.
2. Keep your mouth mostly relaxed/closed (natural resting smile) and avoid covering your face with hands.
3. Upload this MP4 once as a **Private Kaggle Dataset** (e.g., `antardrishti-presenter-base` containing `presenter_base.mp4`).

---

## Step 2 — Export Hindi Voiceover `.wav` from Studio

1. In **Antardrishti Studio**, generate your Hindi Script and Hindi Voice (from Gemini TTS or your cloned VoiceStudio `VoxCPM2` profile).
2. Under **Personal Digital Twin Presenter**, click **`Download Hindi Voice (.wav)`**.
3. Upload that `.wav` file into your Kaggle Notebook session input (`/kaggle/input/...` or `/kaggle/working/voice.wav`).

---

## Step 3 — Kaggle Notebook Setup (Select `GPU T4 x2` or `GPU T4`, Internet ON)

### Cell 1 — Install MuseTalk 1.5 & Download Weights (~3–5 min once per session)
```python
!rm -rf /kaggle/working/MuseTalk
!git clone https://github.com/TMElyralab/MuseTalk.git /kaggle/working/MuseTalk
%cd /kaggle/working/MuseTalk

# Install compatible PyTorch + OpenMMLab + HuggingFace dependencies
!pip install -q --no-cache-dir -r requirements.txt
!pip install -q --no-cache-dir openmim huggingface_hub gdown
!mim install -q mmengine "mmcv==2.1.0" "mmdet==3.2.0" "mmpose==1.2.0"

# Download MuseTalk v1.5 weights & supporting models
!python -c "from huggingface_hub import snapshot_download; snapshot_download('TMElyralab/MuseTalk', local_dir='models')"
!python -c "from huggingface_hub import snapshot_download; snapshot_download('stabilityai/sd-vae-ft-mse', local_dir='models/sd-vae')"
!python -c "from huggingface_hub import snapshot_download; snapshot_download('openai/whisper-tiny', local_dir='models/whisper')"
```

### Cell 2 — Prepare 25 FPS Base Video & 16 kHz Mono Hindi Audio
```python
BASE_VIDEO = "/kaggle/input/antardrishti-presenter-base/presenter_base.mp4"  # Update dataset path
HINDI_WAV  = "/kaggle/working/voice.wav"                                     # Upload downloaded Studio .wav here

# Normalize base video to 25 FPS vertical 1080x1920 and resample Hindi WAV cleanly for Whisper
!ffmpeg -y -i "{BASE_VIDEO}" -r 25 -vf "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920" -an -c:v libx264 -pix_fmt yuv420p /kaggle/working/base_25fps.mp4
!ffmpeg -y -i "{HINDI_WAV}" -ar 16000 -ac 1 /kaggle/working/voice_16k.wav
```

### Cell 3 — Write Config & Run MuseTalk 1.5 (`--use_float16`)
```python
import yaml, pathlib

cfg = {
    "task_0": {
        "video_path": "/kaggle/working/base_25fps.mp4",
        "audio_path": "/kaggle/working/voice_16k.wav",
        "bbox_shift": 0
    }
}
pathlib.Path("/kaggle/working/MuseTalk/configs/inference/antardrishti_task.yaml").write_text(
    yaml.safe_dump(cfg, sort_keys=False)
)

%cd /kaggle/working/MuseTalk
!python -m scripts.inference \
  --inference_config configs/inference/antardrishti_task.yaml \
  --result_dir /kaggle/working/out \
  --unet_model_path models/musetalkV15/unet.pth \
  --unet_config models/musetalkV15/musetalk.json \
  --version v15 \
  --use_float16

!ls -lh /kaggle/working/out
```

---

## Step 4 — Upload Back to Antardrishti Studio & Render

1. Download the generated `.mp4` from `/kaggle/working/out/`.
2. Back in **Antardrishti Studio**, confirm your **Presenter Name** & **Consent checkbox**, select **`Mixed`** (Hook/Outro Avatar + AI Scene Images) or **`Full AI Presenter`**, and click **`Upload Presenter Clip (.mp4)`**.
3. Click **`Create Slide Video`** — Studio's local FFmpeg pipeline composites **1080x1920 framing, Intro/Outro cards, Brand Logo, Video Theme, Devanagari captions + `.srt`, and audible background music** automatically.
