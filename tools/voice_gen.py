#!/usr/bin/env python3
"""Generate trailer voice-over with Doubao speech (seed-audio-1.0, /api/v3/tts/create).

Usage:
  python3 tools/voice_gen.py audition OUT_DIR       # 3 candidate voices per role, one line each
  python3 tools/voice_gen.py final OUT_DIR CAST.json # every line with the chosen voice per role

Auth: header X-Api-Key. In the cloud session the network proxy injects the real key;
elsewhere set DOUBAO_API_KEY. The text prompt describes the speaker and the delivery;
no music or effects are requested (those are mixed separately).
"""
import base64, json, os, sys, time, urllib.request

API = "https://openspeech.bytedance.com/api/v3/tts/create"
KEY = os.environ.get("DOUBAO_API_KEY", "proxy-injected")

STUDIO = "无背景音乐，无音效，安静的录音棚，干声。"

# role -> candidate voice descriptions (A/B/C)
VOICES = {
    "narrator": [
        "中年男性，普通话标准，嗓音低沉温厚，像在讲一段很久以前的事，不要播音腔",
        "五十岁左右的男性，嗓音略带沙哑，沉静克制，像纪录片里的讲述者，轻声",
        "中年女性，普通话标准，声音温润偏低，平静、疏离，像在读一块碑",
    ],
    "runner": [
        "中年男性，北方口音，嗓音粗，说话随口，带一点不耐烦",
        "四十岁男性，嗓门大，衙门差役的腔调，敷衍、急着走",
        "中年男性，声音干哑，懒洋洋，满不在乎",
    ],
    "zhoubo": [
        "七十岁的老年男性，北方口音，嗓音苍老沙哑，平静，句尾下沉",
        "老年男性，声音低而慢，略带气声，像蹲着干活时随口说的",
        "老年男性，嗓音厚、带痰音，语气淡，有一点自嘲",
    ],
    "zhaocheng": [
        "三十岁左右的青壮男性，北方乡音，嗓音粗朗，刚拖完石头，带喘",
        "青年男性，嗓音洪亮，憨直，说到册子时有一点苦笑",
        "二十多岁男性，口音土，声音沙，喘着气说，语速稍快",
    ],
    "lusheng": [
        "二十多岁的青年男性，书卷气，嗓音清，语气带点倔",
        "青年男性，声音偏细，说话慢条斯理，略带讥诮",
        "三十岁男性，嗓音温和，像自言自语，有一点不甘",
    ],
    "amu": [
        "十八九岁的少年，嗓音明亮，带笑，说到自己的屋子有点得意",
        "少年男性，声音清脆，语速快，朝气",
        "二十岁左右男性，嗓音干净，憨，有点不好意思",
    ],
    "xuwen": [
        "三十岁左右的男性，书吏，声音冷静、平，不带感情地念",
        "青年男性，嗓音清瘦，克制，语速均匀，像在念公文",
        "中年男性，声音低、干净，平淡里有一点倦",
    ],
}

# every line in the trailer: (id, role, delivery, text)
LINES = [
    ("n1", "narrator", "平静地、很慢地说道", "长陵神道，石像生将竣。"),
    ("r1", "runner", "随口说道", "工程上剩的料。刻什么，你自己定——只容百字。"),
    ("z1", "zhoubo", "淡淡地说道", "我凿了四十年石头，没有一件写过我的名字。"),
    ("c1", "zhaocheng", "喘着气，苦笑着说道", "册子上不这么写，册子上写「力夫一名」。"),
    ("l1", "lusheng", "带点倔地说道", "一环一环下来，最后算谁的？"),
    ("a1", "amu", "有点得意地说道", "这屋是我自己的。现在只有骨头。"),
    ("x1", "xuwen", "平平地念道", "石匠若干，力夫若干，木匠若干。天天如此。"),
    ("n2", "narrator", "很慢地说道", "六个人。一百个字。"),
    ("x2", "xuwen", "抬起头，压低声音，缓缓问道", "——那谁记你？"),
    ("n3", "narrator", "平静地、很慢地说道", "六百年后，有人读到这块碑。他只知道，石头上写了什么。"),
    ("n4", "narrator", "轻声问道", "你会把谁，刻上去？"),
]
AUDITION = {"narrator": "n3", "runner": "r1", "zhoubo": "z1", "zhaocheng": "c1", "lusheng": "l1", "amu": "a1", "xuwen": "x2"}
ROLE_NAME = {"narrator": "旁白", "runner": "差役", "zhoubo": "周伯", "zhaocheng": "赵成", "lusheng": "陆生", "amu": "阿木", "xuwen": "许文"}


def tts(role, voice, delivery, text, out):
    prompt = f"{STUDIO}{ROLE_NAME[role]}（{voice}）{delivery}：“{text}”"
    body = {"model": "seed-audio-1.0", "text_prompt": prompt,
            "audio_config": {"format": "mp3", "sample_rate": 48000, "pitch_rate": 0, "speech_rate": 0, "loudness_rate": 0},
            "watermark": {}}
    for attempt in range(4):
        try:
            req = urllib.request.Request(API, json.dumps(body).encode(), {"Content-Type": "application/json", "X-Api-Key": KEY})
            d = json.load(urllib.request.urlopen(req, timeout=300))
            open(out, "wb").write(base64.b64decode(d["audio"]))
            print(f"{os.path.basename(out)}  {d.get('duration')}s", flush=True)
            return
        except Exception as e:
            print(f"retry {os.path.basename(out)}: {str(e)[:120]}", flush=True)
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"failed: {out}")


def main():
    mode, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    line = {l[0]: l for l in LINES}
    if mode == "audition":
        for role, lid in AUDITION.items():
            _, _, delivery, text = line[lid]
            for i, v in enumerate(VOICES[role]):
                f = os.path.join(out, f"{role}_{'ABC'[i]}.mp3")
                if not os.path.exists(f):
                    tts(role, v, delivery, text, f)
    else:
        cast = json.load(open(sys.argv[3]))  # {"narrator": "A", ...}
        for lid, role, delivery, text in LINES:
            f = os.path.join(out, f"{lid}.mp3")
            if not os.path.exists(f):
                tts(role, VOICES[role]["ABC".index(cast[role])], delivery, text, f)


if __name__ == "__main__":
    main()
