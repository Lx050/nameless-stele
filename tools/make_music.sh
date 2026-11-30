#!/usr/bin/env bash
# Build the game's music cues from openly licensed guqin recordings on Wikimedia Commons
# (performer: Charlie Huang; see game/assets/music/CREDITS.md for licences and sources).
# Usage: tools/make_music.sh <dir with the original .ogg files>
# Each cue is an excerpt with fade-in/out, loudness-normalised to -20 LUFS, 96 kbps MP3.
set -euo pipefail
SRC="$1"
OUT="$(cd "$(dirname "$0")/.." && pwd)/game/assets/music"
mkdir -p "$OUT"

# cue | source file | start (s) | duration (s)
CUES=(
  "title|Qiu Feng Ci.ogg|0|100"
  "zhoubo|Liu Shui.ogg|0|110"
  "zhaocheng|Pingsha Luoyan.ogg|0|110"
  "liuniang|Pei Lan.ogg|0|110"
  "lusheng|Guqin-Zuiyu Changwan.ogg|0|110"
  "amu|Jiu Kuang.ogg|0|100"
  "xuwen|Kongzi Duyi.ogg|0|110"
  "farewell|Guqin-Yangguan Sandie.ogg|0|150"
  "later|MHSN clip.ogg|0|60"
)

cue() {
  local name="$1" file="$2" start="$3" dur="$4"
  [ -s "$SRC/$file" ] || { echo "skip $name (missing $file)"; return; }
  local len; len=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SRC/$file")
  dur=$(python3 -c "print(min($dur, $len - $start))")
  local fo; fo=$(python3 -c "print(max(0, $dur - 5))")
  ffmpeg -v error -y -ss "$start" -t "$dur" -i "$SRC/$file" \
    -af "afade=t=in:d=3,afade=t=out:st=$fo:d=5,loudnorm=I=-20:TP=-2:LRA=11" \
    -ar 44100 -ac 2 -b:a 96k "$OUT/$name.mp3"
  echo "$name: $(python3 -c "print(round($dur))")s $(du -k "$OUT/$name.mp3" | cut -f1)KB"
}

for c in "${CUES[@]}"; do IFS='|' read -r n f s d <<<"$c"; cue "$n" "$f" "$s" "$d"; done

# 取舍（第二、三幕）：两段公有领域短录音（泛音、正调音阶），中间留白，循环播放
if [ -s "$SRC/Fanyin.ogg" ] && [ -s "$SRC/Zheng diao.ogg" ]; then
  ffmpeg -v error -y -i "$SRC/Fanyin.ogg" -i "$SRC/Zheng diao.ogg" \
    -filter_complex "[0:a]apad=pad_dur=6[a0];[1:a]apad=pad_dur=8[a1];[a0][a1]concat=n=2:v=0:a=1,afade=t=in:d=2,loudnorm=I=-23:TP=-3[o]" \
    -map "[o]" -ar 44100 -ac 2 -b:a 96k "$OUT/choice.mp3"
  echo "choice: $(du -k "$OUT/choice.mp3" | cut -f1)KB"
fi
