#!/usr/bin/env python3
"""Download the pictures listed in app/remote-media.json into app/media (resized to 640px).
Runs in the GitHub Pages workflow; also works locally if you have internet and Pillow."""
import json, os, sys, urllib.request, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')
cfg = json.load(open(os.path.join(APP, 'remote-media.json')))
from PIL import Image
fail = 0
for f in cfg['files']:
    out = os.path.join(APP, f['dest'])
    if os.path.exists(out): continue
    try:
        req = urllib.request.Request(f['url'], headers={'User-Agent': 'personal-workout-app-build/1.0 (GitHub Actions)'})
        data = urllib.request.urlopen(req, timeout=60).read()
        im = Image.open(io.BytesIO(data)).convert('RGB'); im.thumbnail((640, 640)); im.save(out, quality=80, optimize=True)
        print('ok', f['dest'])
    except Exception as e:
        fail += 1; print('FAILED', f['dest'], e, file=sys.stderr)
sys.exit(1 if fail else 0)
