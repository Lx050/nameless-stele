#!/usr/bin/env python3
"""Auto-rig a character GLB and retarget animations with the Aholo Lux3D API.

Usage: python3 tools/aholo_rig.py <id> <upload.glb> <Anim1,Anim2,...>
  <upload.glb>: a < 5 MB copy of the character model (JPEG/PNG textures, no WebP),
                e.g. made with `gltf-transform resize` + `gltf-transform jpeg --formats '*'`.
Output: game/assets/models/<id>_anim.glb (all clips combined, in place); run
tools/optimize_models.sh afterwards to shrink it.
Note: the service names the combined clips animation_1, animation_2, ... in request
order; rename them (e.g. with @gltf-transform/core) so the game finds /walk/ and /idle/.
The model must be in T- or A-pose, otherwise rigging fails with MODEL_NOT_RIGGABLE.
"""
import json, os, sys, time, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aholo_gen as g  # noqa: E402


def run(path, body):
    while True:
        r = g.call("POST", path, body)
        if r.get("c") == "0":
            return r["d"]
        if r.get("c") == "GENERATION_CONCURRENCY_LIMIT_EXCEEDED":
            time.sleep(30); continue
        raise RuntimeError(r)


def main():
    cid, glb, anims = sys.argv[1], sys.argv[2], sys.argv[3].split(",")
    m = g.load_manifest()
    ent = m.setdefault(cid + "_anim", {"source": cid, "animations": anims})
    if not ent.get("rigUrl"):
        url = g.upload(glb)
        tid = run("/animations/rig/task/create", {"modelUrl": url})
        print("rig task", tid, flush=True)
        outs = g.wait(tid)
        ent["rigUrl"] = next(o for o in outs if o.startswith("http"))
        ent["rigTask"] = tid; g.save_manifest(m)
    tid = run("/animations/retarget/task/create", {
        "rigModelUrl": ent["rigUrl"], "animationIds": anims,
        "animationOutputMode": "combined", "outFormat": "glb", "animateInPlace": True})
    print("retarget task", tid, flush=True)
    outs = g.wait(tid)
    ent["retargetTask"] = tid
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
        url = url or j.get("animationGlbUrl") or j.get("url")
    if not url:
        raise RuntimeError(outs)
    dst = os.path.join(g.OUT, cid + "_anim.glb")
    urllib.request.urlretrieve(url, dst)
    ent["glb"] = os.path.basename(dst); g.save_manifest(m)
    print("saved", dst, os.path.getsize(dst), flush=True)


if __name__ == "__main__":
    main()
