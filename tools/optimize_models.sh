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
  [ "$(stat -c %s "$f")" -gt 2000000 ] || continue
  mv "$f" "$D/raw/$n"
  tmp=$(mktemp -d)
  "$GT" resize "$D/raw/$n" "$tmp/a.glb" --width 1024 --height 1024 >/dev/null
  "$GT" webp "$tmp/a.glb" "$tmp/b.glb" --quality 80 >/dev/null
  "$GT" quantize "$tmp/b.glb" "$f" >/dev/null
  rm -rf "$tmp"
  echo "$n: $(stat -c %s "$D/raw/$n") -> $(stat -c %s "$f")"
done

# Second pass, every model: drop unused resources, then meshopt geometry/animation compression
# (EXT_meshopt_compression; decoded in the browser by game/vendor/meshopt). Skips files already done.
for f in "$D"/*.glb; do
  grep -q EXT_meshopt_compression "$f" && continue
  tmp=$(mktemp -d)
  before=$(stat -c %s "$f")
  "$GT" prune "$f" "$tmp/a.glb" >/dev/null
  "$GT" meshopt "$tmp/a.glb" "$f" --level medium >/dev/null
  rm -rf "$tmp"
  echo "$(basename "$f") meshopt: $before -> $(stat -c %s "$f")"
done
