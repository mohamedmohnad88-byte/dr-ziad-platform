---
name: professional-video-editing
description: "Cut, trim, concatenate, speed-ramp, and transcode video/audio using FFmpeg and auto-editor. Use for any FFmpeg workflow: trimming, concatenation, speed ramps, format conversion, audio extraction, and silence-based auto-cuts."
---

# Professional Video Editing (FFmpeg)

Available tools: **FFmpeg 9.1** and **auto-editor 31.12** (both installed in this environment).

## Tool Locations
- FFmpeg: `C:\Users\Admin\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_*/ffmpeg-9.1-full_build/bin/ffmpeg.exe`
- auto-editor: `auto-editor` on PATH (via Python Scripts)

When running from a shell that lacks FFmpeg on PATH, use the full path above or set:
```bash
export PATH="$PATH:/c/Users/Admin/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.1-full_build/bin"
```

## Core Workflows

### 1. Trim / Cut (frame-accurate, re-encode)
```bash
ffmpeg -i input.mp4 -ss 00:00:30 -to 00:01:00 -c:v libx264 -c:a aac output.mp4
```
- `-ss` before `-i` = fast seek (keyframe). After `-i` = accurate decode.
- For accuracy use: `ffmpeg -i input.mp4 -ss 00:00:30 -to 00:01:00 -c copy out.mp4` won't be frame-accurate; re-encode for precision.

### 2. Fast Cut (no re-encode, keyframe-aligned)
```bash
ffmpeg -i input.mp4 -ss 30 -to 60 -c copy output.mp4
```
Fast, lossless, but cuts land on nearest keyframe.

### 3. Concatenate clips
Create a `list.txt`:
```
file 'clip1.mp4'
file 'clip2.mp4'
```
```bash
ffmpeg -f concat -safe 0 -i list.txt -c copy output.mp4
```
All clips must share codec/resolution. Re-encode (`-c:v libx264 -c:a aac`) if they differ.

### 4. Speed Ramp (slow-mo / fast)
```bash
# 0.5x slow-mo on video + audio tempo
ffmpeg -i input.mp4 -filter:v "setpts=2.0*PTS" -filter:a "atempo=0.5" output.mp4
# 2x fast
ffmpeg -i input.mp4 -filter:v "setpts=0.5*PTS" -filter:a "atempo=2.0" output.mp4
```
`setpts`: 2.0 = half speed. `atempo`: 0.5 = half tempo. Chain atempo for >2x (<0.5): `atempo=2.0,atempo=2.0` = 4x.

### 5. Extract audio
```bash
ffmpeg -i input.mp4 -vn -acodec libmp3lame -q:a 2 audio.mp3
```

### 6. Add background music under video
```bash
ffmpeg -i video.mp4 -i bgm.mp3 -shortest -map 0:v -map 1:a -c:v copy -c:a aac output.mp4
```

### 7. Transcode / normalize for upload (e.g. H.264 1080p)
```bash
ffmpeg -i input.mkv -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2" -c:v libx264 -preset slow -crf 18 -c:a aac -b:a 192k output.mp4
```
For vertical (TikTok/Reels/Shorts): use `1080:1920`.

## auto-editor (silence-based auto-cut)

Cuts silent sections from talking-head video automatically.

```bash
# Cut silences, output a new video
auto-editor input.mp4 -o output.mp4

# Tune sensitivity (0-100), threshold
auto-editor input.mp4 --sensitivity 50 --silence 0.3 -o output.mp4

# Output SRT of kept segments instead of cutting
auto-editor input.mp4 --srt -o kept.srt
```
Common flags: `--silence <sec>` min silence to cut, `--sensitivity <0-100>`, `--min-silence`, `--cutoff`, `--srt`, `--srt-language`.

## TikTok / Short-Form Notes
- Vertical: 1080x1920.
- Hook in first 1–3s; keep total 15–60s.
- Speed ramp on B-roll; punch-in on emphasis (crop/scale 1.1x).
- Burn captions for sound-off viewers (use `drawtext` filter or a caption track).

## Burn Subtitles
```bash
ffmpeg -i video.mp4 -vf "subtitles=captions.srt:force_style='Fontname=Arial,FontSize=24'" output.mp4
```

## Verification
Always confirm output: `ffprobe -v quiet -show_format -show_streams out.mp4` and check duration/codec/resolution.
