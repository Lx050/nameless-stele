#!/usr/bin/env python3
"""Subset LXGW WenKai to the characters the game actually uses.

Usage: python3 tools/subset_font.py /path/to/LXGWWenKai-Regular.ttf
Source font: https://github.com/lxgw/LxgwWenKai (SIL Open Font License 1.1)
Needs: pip install fonttools brotli
"""
import glob, os, subprocess, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
game = os.path.join(root, "game")
chars = set(chr(c) for c in range(0x20, 0x7F))
chars |= set("□　·…—「」『』（）《》，。、：；！？“”‘’▾%")
for f in glob.glob(os.path.join(game, "js", "*.js")) + [os.path.join(game, "index.html")]:
    chars |= set(open(f, encoding="utf-8").read())
chars = sorted(c for c in chars if c.isprintable())
out = os.path.join(game, "assets", "fonts", "wenkai-subset.woff2")
os.makedirs(os.path.dirname(out), exist_ok=True)
subprocess.run([sys.executable, "-m", "fontTools.subset", sys.argv[1],
                "--text=" + "".join(chars), "--flavor=woff2", "--output-file=" + out,
                "--layout-features=*", "--no-hinting"], check=True)
print(f"{len(chars)} glyphs -> {out} ({os.path.getsize(out)} bytes)")
