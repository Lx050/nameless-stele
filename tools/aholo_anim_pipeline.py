#!/usr/bin/env python3
"""Lock image -> A-pose image -> 3D model -> auto-rig -> retargeted clips, for each character.

Usage: python3 tools/aholo_anim_pipeline.py [id ...]
Env:   AHOLO_API_KEY (or a proxy that injects it), GT=/path/to/gltf-transform,
       GT_NODE_DIR=<dir with @gltf-transform/core installed> (for clip renaming),
       WORK=<scratch dir>
Why:   Aholo auto-rig only accepts T/A-pose models; the lock images show people working
       with bent arms and tools, so an A-pose image of the same person is made first.
Each step is recorded in game/assets/models/manifest.json under "<id>_anim", so a
re-run resumes where it stopped. Output: game/assets/models/<id>_anim.glb (raw size;
run tools/optimize_models.sh afterwards).
"""
import json, os, shutil, subprocess, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aholo_gen as g  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.environ.get("WORK", "/tmp/aholo_anim")
GT = os.environ.get("GT", "gltf-transform")

TPOSE = ("保持同一人物的面貌、发型首服、衣着款式与配色、鞋履完全不变，改为标准T字站姿：正面全身，"
         "双腿并拢站直，双臂完全伸直向身体两侧水平平举、与肩同高、与身体成90度，肘部绝不弯曲，"
         "手掌张开朝下，手中不拿任何工具或物件，衣袖自然下垂，纯浅灰色背景，无其他物体")
APOSE = ("保持同一人物的面貌、发型首服、衣着款式与配色、鞋履完全不变，改为标准A字站姿：正面全身，"
         "双腿微分站直，双臂伸直自然外展约35度离开身体，手掌张开朝下，手中不拿任何工具或物件，"
         "纯浅灰色背景，无其他物体")

# clips in request order -> names used by the game (idle / talk / walk / work)
CHARS = {
    "zhoubo":    dict(lock="orI4gAUAtV", clips=["Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Fixing_Kneeling"]),
    "zhaocheng": dict(lock="nqSioZ4twr", clips=["Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Push_Loop"]),
    "liuniang":  dict(lock="PQKUwHbkwd", clips=["Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Interact"]),
    "lusheng":   dict(lock="SJ3raWCjMc", clips=["Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Idle_FoldArms_Loop"]),
    "amu":       dict(lock="PApVw4rV0t", clips=["Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Fixing_Kneeling"]),
    "xuwen":     dict(lock="6AueCDZnjt", clips=["Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Idle_FoldArms_Loop"]),
}


def to_jpeg_url(src_url, name):
    """Aholo fails on PNG inputs: download, re-encode as JPEG, upload via OUS."""
    from PIL import Image
    raw = os.path.join(WORK, name + ".src")
    jpg = os.path.join(WORK, name + ".jpg")
    urllib.request.urlretrieve(src_url, raw)
    im = Image.open(raw).convert("RGB")
    im.thumbnail((1400, 1400))
    im.save(jpg, quality=92)
    return g.upload(jpg)


def step(ent, key, fn, m):
    if not ent.get(key):
        ent[key] = fn()
        g.save_manifest(m)
        print(f"  {key}: {ent[key]}", flush=True)
    return ent[key]


def run_task(path, body):
    r = g.call("POST", path, body)
    while r.get("c") == "GENERATION_CONCURRENCY_LIMIT_EXCEEDED":
        import time; time.sleep(30); r = g.call("POST", path, body)
    if r.get("c") != "0":
        raise RuntimeError(r)
    return r["d"]


def first_url(outs, ext=None):
    for o in outs:
        if o.startswith("http") and (not ext or ext in o.split("?")[0].lower()):
            return o
    raise RuntimeError(outs)


def pipeline(cid):
    cfg = CHARS[cid]
    m = g.load_manifest()
    ent = m.setdefault(cid + "_anim", {"source": cid, "animations": cfg["clips"]})
    ent["animations"] = cfg["clips"]
    print(f"== {cid}", flush=True)
    lock_url = g.resolve("https://aka.doubaocdn.com/s/" + cfg["lock"])
    prompt = TPOSE if ent.get("pose") == "T" else APOSE
    t = step(ent, "aposeImageTask", lambda: run_task("/generate/multimodal-to-image/task/create", {"img": lock_url, "prompt": prompt}), m)
    step(ent, "aposeImage", lambda: first_url(g.wait(t)), m)
    step(ent, "aposeImageJpeg", lambda: to_jpeg_url(ent["aposeImage"], cid + "_apose"), m)
    t = step(ent, "aposeModelTask", lambda: run_task("/generate/img-to-3d/task/create", {"img": ent["aposeImageJpeg"], "version": "G1", "faceCount": 30000, "outputFormat": ["glb"]}), m)
    step(ent, "aposeModel", lambda: first_url(g.wait(t), ".glb"), m)

    def upload_model():
        raw = os.path.join(WORK, cid + "_apose.glb")
        urllib.request.urlretrieve(ent["aposeModel"], raw)
        subprocess.run([GT, "resize", raw, raw + ".r.glb", "--width", "1024", "--height", "1024"], check=True, capture_output=True)
        subprocess.run([GT, "jpeg", raw + ".r.glb", raw + ".up.glb", "--quality", "85", "--formats", "*"], check=True, capture_output=True)
        return g.upload(raw + ".up.glb")
    step(ent, "aposeModelUpload", upload_model, m)
    t = step(ent, "rigTask", lambda: run_task("/animations/rig/task/create", {"modelUrl": ent["aposeModelUpload"]}), m)
    step(ent, "rigUrl", lambda: first_url(g.wait(t)), m)
    t = step(ent, "retargetTask", lambda: run_task("/animations/retarget/task/create", {
        "rigModelUrl": ent["rigUrl"], "animationIds": cfg["clips"], "animationOutputMode": "combined",
        "outFormat": "glb", "animateInPlace": True}), m)

    def fetch():
        outs = g.wait(t)
        url = None
        for o in outs:
            if o.startswith("http"):
                url = o; break
            try:
                j = json.loads(o)
            except ValueError:
                continue
            for a in j.get("actions", []):
                url = url or a.get("animationGlbUrl")
        if not url:
            raise RuntimeError(outs)
        raw = os.path.join(WORK, cid + "_anim_raw.glb")
        urllib.request.urlretrieve(url, raw)
        dst = os.path.join(g.OUT, cid + "_anim.glb")
        node_dir = os.environ.get("GT_NODE_DIR", ".")  # ESM resolves imports next to the script
        shutil.copy(os.path.join(ROOT, "tools", "rename_clips.mjs"), os.path.join(node_dir, "rename_clips.mjs"))
        subprocess.run(["node", "rename_clips.mjs", raw, dst, *cfg["clips"]], check=True, cwd=node_dir)
        return os.path.basename(dst)
    step(ent, "glb", fetch, m)


def main():
    os.makedirs(WORK, exist_ok=True)
    ids = sys.argv[1:] or list(CHARS)
    for cid in ids:
        try:
            try:
                pipeline(cid)
            except RuntimeError as e:
                # arms not spread enough: redo once from a T-pose image
                m = g.load_manifest(); ent = m.get(cid + "_anim", {})
                if "MODEL_NOT_RIGGABLE" not in str(e) or ent.get("pose") == "T":
                    raise
                print("  not riggable, retrying with a T-pose image", flush=True)
                for k in ["aposeImageTask", "aposeImage", "aposeImageJpeg", "aposeModelTask", "aposeModel",
                          "aposeModelUpload", "rigTask", "rigUrl", "retargetTask", "glb"]:
                    ent.pop(k, None)
                ent["pose"] = "T"; g.save_manifest(m)
                pipeline(cid)
        except Exception as e:  # keep going with the next character
            print(f"  {cid} FAILED: {e}", flush=True)
            if "no credits" in str(e):
                break


if __name__ == "__main__":
    main()
