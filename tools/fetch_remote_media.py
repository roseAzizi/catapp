#!/usr/bin/env python3
"""Download the pictures listed in app/remote-media.json into app/media (resized to 640px).
Runs in the GitHub Pages workflow; also works locally if you have internet and Pillow."""
import json, os, sys, urllib.request, io, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')
cfg = json.load(open(os.path.join(APP, 'remote-media.json')))
from PIL import Image
fail = 0
for f in cfg['files']:
    out = os.path.join(APP, f['dest'])
    if os.path.exists(out): continue
    for attempt in range(5):
        try:
            req = urllib.request.Request(f['url'], headers={'User-Agent': 'catapp-personal-build/1.0 (https://github.com/roseAzizi/catapp)'})
            data = urllib.request.urlopen(req, timeout=60).read()
            im = Image.open(io.BytesIO(data)).convert('RGB'); im.thumbnail((640, 640)); im.save(out, quality=80, optimize=True)
            print('ok', f['dest']); break
        except Exception as e:
            print('retrying', f['dest'], e, file=sys.stderr); time.sleep(10 * (attempt + 1))
    else:
        fail += 1; print('::warning::could not download ' + f['dest'] + ' (the app shows it as missing until the next deploy)')
    time.sleep(3)  # be polite to Wikimedia
sys.exit(0)  # a missing picture should not block the deploy
