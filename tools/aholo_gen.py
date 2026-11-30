#!/usr/bin/env python3
"""Generate 3D assets for 无名碑 via Aholo Lux3D API (text-to-3d / img-to-3d).

Usage: python3 tools/aholo_gen.py [asset_id ...]
API key: env AHOLO_API_KEY (sent raw in the Authorization header, no Bearer).
Results are written to game/assets/models/<id>.glb and recorded in
game/assets/models/manifest.json. Already-downloaded assets are skipped.
Tasks run one at a time (the platform limits concurrent generation tasks).
"""
import json, os, sys, time, urllib.request, urllib.error

API = "https://api.aholo.cn/lux3d/v1"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "game", "assets", "models")
MANIFEST = os.path.join(OUT, "manifest.json")
KEY = os.environ.get("AHOLO_API_KEY", "proxy-injected")

STYLE = ("明代1438年北方陵寝工地写实风格，低饱和材质本色，石灰青灰、旧麻褐、木灰，"
         "表面有真实磨损和使用痕迹，无文字，无现代物品，单个物体，无底座地面")

def lock(short):  # character lock image (front full body) on doubao CDN
    return {"lock": "https://aka.doubaocdn.com/s/" + short}

ASSETS = [
    # characters: image-to-3d from the approved front lock images
    dict(id="shenyan", kind="img", **lock("sjM3dlEFbB")),
    dict(id="zhoubo", kind="img", **lock("orI4gAUAtV")),
    dict(id="zhaocheng", kind="img", **lock("nqSioZ4twr")),
    dict(id="liuniang", kind="img", **lock("PQKUwHbkwd")),
    dict(id="lusheng", kind="img", **lock("SJ3raWCjMc")),
    dict(id="amu", kind="img", **lock("PApVw4rV0t")),
    dict(id="xuwen", kind="img", **lock("6AueCDZnjt")),
    # props: text-to-3d
    dict(id="elephant", kind="text", prompt="明代陵墓神道石像生：一尊青白石雕卧象，造型浑厚古朴，石材表面有凿痕与风化，" + STYLE),
    dict(id="horse", kind="text", prompt="明代陵墓神道石像生：一尊青白石雕立马，体态敦实，石材凿痕清晰，" + STYLE),
    dict(id="rough_beast", kind="text", prompt="一块尚未完成的石雕：青石大块上只粗凿出蹲坐石兽的大致轮廓，头部已成形，身体仍是方整石料，表面满是新鲜凿痕，" + STYLE),
    dict(id="stone_sledge", kind="text", prompt="一块方整青石料放在木制拖排和圆木滚杠上，粗麻绳捆扎，绳头散落，" + STYLE),
    dict(id="timber_frame", kind="text", prompt="一座尚未完成的小木屋骨架：几根立柱和横梁以榫卯连接，没有墙和屋顶，旁边散落木料和木屑，" + STYLE),
    dict(id="mason_bench", kind="text", prompt="旧木石匠工作台，台面放着扁头铁凿、小铁锤、木槌和一块带浅浮雕纹样的裂纹青石，粗麻垫布，" + STYLE),
    dict(id="weaving_table", kind="text", prompt="矮木案上放着竹编笸箩、麻线团、叠好的粗麻布件和一个素面抽绳旧布袋，" + STYLE),
    dict(id="scribe_desk", kind="text", prompt="一张旧木矮书桌，桌面上放着一摞线装旧书、一方石砚、一个笔架挂着几支毛笔、两卷纸，" + STYLE),
    dict(id="sketch_table", kind="text", prompt="画师的木画案：铺着画有石兽线稿的宣纸（线条抽象无文字）、镇纸、笔洗和几支毛笔，" + STYLE),
    dict(id="work_shed", kind="text", prompt="明代工地简易工棚：四根木柱撑起茅草与芦席顶，三面敞开，棚下堆少量石料，" + STYLE),
]

def call(method, path, body=None, tries=6):
    data = json.dumps(body).encode() if body is not None else None
    for i in range(tries):
        req = urllib.request.Request(API + path, data=data, method=method,
                                     headers={"Authorization": KEY, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            # gateway hiccups: retry with backoff (a create may then be retried, so only for 5xx/network)
            if isinstance(e, urllib.error.HTTPError) and e.code < 500 or i == tries - 1:
                raise
            time.sleep(5 * (i + 1))

def resolve(url):
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k): return None
    op = urllib.request.build_opener(NoRedirect)
    try:
        op.open(url, timeout=30)
    except urllib.error.HTTPError as e:
        if e.code in (301, 302, 303, 307, 308): return e.headers["Location"]
        raise
    return url

def load_manifest():
    if os.path.exists(MANIFEST):
        return json.load(open(MANIFEST, encoding="utf-8"))
    return {}

def save_manifest(m):
    json.dump(m, open(MANIFEST, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

def upload(path):
    """Upload a local image through the Asset/OUS service and return its public URL."""
    import hashlib, uuid
    tok = call_raw("GET", "https://api.aholo.cn/asset/v1/token")
    data = open(path, "rb").read()
    md5 = hashlib.md5(data).hexdigest()
    b = uuid.uuid4().hex
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"md5\"\r\n\r\n{md5}\r\n"
            f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{os.path.basename(path)}\"\r\n"
            f"Content-Type: application/octet-stream\r\n\r\n").encode() + data + f"\r\n--{b}--\r\n".encode()
    hdr = {"ous-token-v2": tok["ousToken"], "Content-Type": f"multipart/form-data; boundary={b}"}
    req = urllib.request.Request(tok["globalDomain"] + "/ous/api/v2/single/upload", data=body, method="POST", headers=hdr)
    r = json.loads(urllib.request.urlopen(req, timeout=120).read())
    if r.get("c") != "0": raise RuntimeError(r)
    for _ in range(60):
        req = urllib.request.Request(tok["globalDomain"] + "/ous/api/v2/upload/status", headers={"ous-token-v2": tok["ousToken"]})
        st = json.loads(urllib.request.urlopen(req, timeout=60).read())["d"]
        if st.get("status") == 5: return st["url"]
        if st.get("status") in (6, 8): raise RuntimeError(st)
        time.sleep(1)
    raise RuntimeError("upload timeout")

def call_raw(method, url):
    req = urllib.request.Request(url, method=method, headers={"Authorization": KEY})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())

def image_url(a):
    if a.get("img"):
        return a["img"]
    # Prefer a local JPEG copy of the lock image (LOCK_DIR/<short>.jpg) uploaded via OUS;
    # some CDN-hosted lock images are PNG bytes behind a .jpeg URL and fail server-side.
    short = a["lock"].rsplit("/", 1)[1]
    local = os.path.join(os.environ.get("LOCK_DIR", ""), short + ".jpg")
    if os.environ.get("LOCK_DIR") and os.path.exists(local):
        return upload(local)
    return resolve(a["lock"])

def create(a):
    if a["kind"] == "img":
        body = {"img": image_url(a), "version": "G1", "faceCount": 30000, "outputFormat": ["glb"]}
        path = "/generate/img-to-3d/task/create"
    else:
        body = {"prompt": a["prompt"], "style": "photorealistic", "version": "G1",
                "faceCount": 30000, "outputFormat": ["glb"]}
        path = "/generate/text-to-3d/task/create"
    while True:
        r = call("POST", path, body)
        if r.get("c") == "0": return r["d"]
        if r.get("c") == "GENERATION_CONCURRENCY_LIMIT_EXCEEDED":
            print("  busy, waiting...", flush=True); time.sleep(30); continue
        raise RuntimeError(r)

def wait(tid):
    while True:
        r = call("GET", f"/generate/task/get?taskid={tid}")["d"]
        if r["status"] == 3: return [o["content"] for o in r.get("outputs") or [] if o and o.get("content")]
        if r["status"] in (4, 6): raise RuntimeError(r)
        time.sleep(20)

def main():
    want = set(sys.argv[1:])
    m = load_manifest()
    for a in ASSETS:
        if want and a["id"] not in want: continue
        dst = os.path.join(OUT, a["id"] + ".glb")
        if os.path.exists(dst): continue
        ent = m.get(a["id"], {})
        try:
            tid = ent.get("taskId") or create(a)
            m[a["id"]] = {**{k: v for k, v in a.items() if k != "id"}, "taskId": tid}; save_manifest(m)
            print(f"{a['id']}: task {tid}", flush=True)
            urls = wait(tid)
            glb = next(u for u in urls if ".glb" in u.split("?")[0].lower())
            urllib.request.urlretrieve(glb, dst)
            m[a["id"]]["glb"] = os.path.basename(dst); save_manifest(m)
            print(f"{a['id']}: saved {os.path.getsize(dst)} bytes", flush=True)
        except Exception as e:
            print(f"{a['id']}: FAILED {e}", flush=True)
            m.setdefault(a["id"], {})["error"] = str(e)[:300]; m[a["id"]].pop("taskId", None); save_manifest(m)

if __name__ == "__main__":
    main()
