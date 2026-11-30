#!/usr/bin/env bash
# Shrink Aholo GLBs for the web: textures -> 1024px WebP, vertex quantization.
# Raw downloads are kept in game/assets/models/raw/ (git-ignored).
# Needs: npm i -g @gltf-transform/cli   (or set GT=/path/to/gltf-transform)
set -euo pipefail
GT=${GT:-gltf-transform}
D="$(cd "$(dirname "$0")/.." && pwd)/game/assets/models"
mkdir -p "$D/raw"
for f in "$D"/*.glb; do
  n=$(basename "$f")
  [ "$(stat -c %s "$f")" -gt 3000000 ] || continue
  mv "$f" "$D/raw/$n"
  tmp=$(mktemp -d)
  "$GT" resize "$D/raw/$n" "$tmp/a.glb" --width 1024 --height 1024 >/dev/null
  "$GT" webp "$tmp/a.glb" "$tmp/b.glb" --quality 80 >/dev/null
  "$GT" quantize "$tmp/b.glb" "$f" >/dev/null
  rm -rf "$tmp"
  echo "$n: $(stat -c %s "$D/raw/$n") -> $(stat -c %s "$f")"
done
