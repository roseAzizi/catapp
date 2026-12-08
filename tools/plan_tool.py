#!/usr/bin/env python3
"""Helper for editing catapp's plan.json and pictures. Standard library only,
except `add-media` and `sheet`, which need Pillow (pip install pillow).

  python3 tools/plan_tool.py validate          check plan.json for mistakes
  python3 tools/plan_tool.py list              every exercise, rung and its picture status
  python3 tools/plan_tool.py gaps              moves that still have no picture
  python3 tools/plan_tool.py add-media EX_ID RUNG IMG [IMG ...] [--match exact|close] [--note TEXT] [--source TEXT]
        RUNG is a rung number counted from 1, "alt:<id>" for an alternative, or "task" for warm-up items.
        Images are resized to 640px, saved to app/media/, and wired into plan.json.
  python3 tools/plan_tool.py sheet OUT.png IMG [IMG ...]   contact sheet to eyeball pictures before adding
  python3 tools/plan_tool.py bump                bump the service worker version so phones update
"""
import json, os, re, sys, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')
PLAN = os.path.join(APP, 'plan.json')

def load():
    with open(PLAN, encoding='utf-8') as f: return json.load(f)
def save(p):
    with open(PLAN, 'w', encoding='utf-8') as f: json.dump(p, f, indent=1, ensure_ascii=False); f.write('\n')

def media_targets(ex_id, ex):
    """yield (label, dict-with-media) for everything in an exercise that shows a picture"""
    if ex['kind'] == 'task': yield ('task', ex)
    for i, r in enumerate(ex.get('rungs', [])): yield (str(i + 1), r)
    for a in ex.get('alternatives', []): yield ('alt:' + a['id'], a)

def validate(p, quiet=False):
    errs = []
    global REMOTE
    rp = os.path.join(APP, 'remote-media.json')
    REMOTE = {f['dest'] for f in json.load(open(rp))['files']} if os.path.exists(rp) else set()
    ex = p.get('exercises', {})
    for sid, s in p.get('sessions', {}).items():
        for b in s.get('blocks', []):
            for b_key in ('id', 'title', 'style', 'items'):
                if b_key not in b: errs.append(f'session {sid}: block missing "{b_key}"')
            if b.get('style') not in ('checklist', 'superset', 'circuit', 'holds'): errs.append(f'session {sid}/{b.get("id")}: unknown style {b.get("style")}')
            for it in b.get('items', []):
                if it not in ex: errs.append(f'session {sid}/{b.get("id")}: unknown exercise "{it}"')
                elif b.get('style') in ('superset', 'circuit') and ex[it]['kind'] != 'ladder': errs.append(f'{it}: supersets/circuits need kind "ladder"')
    for c in p.get('schedule', {}).get('cycle', []):
        if c not in p.get('sessions', {}): errs.append(f'schedule: unknown session "{c}"')
    for eid, e in ex.items():
        k = e.get('kind')
        if k not in ('task', 'ladder', 'hold'): errs.append(f'{eid}: kind must be task, ladder or hold'); continue
        if k == 'task' and not (e.get('count') or e.get('seconds')): errs.append(f'{eid}: task needs "count" or "seconds"')
        if k == 'ladder':
            for f in ('sets', 'reps', 'rest', 'rungs', 'type'):
                if f not in e: errs.append(f'{eid}: ladder missing "{f}"')
            for i, r in enumerate(e.get('rungs', [])):
                if r.get('type') == 'time' and not all(x in r.get('seconds', {}) for x in ('start', 'step', 'max')): errs.append(f'{eid} rung {i+1}: time rung needs seconds.start/step/max')
                L = r.get('load')
                if L and L.get('direction') not in ('up', 'down'): errs.append(f'{eid} rung {i+1}: load.direction must be up or down')
        if k == 'hold':
            for f in ('holds', 'seconds', 'rungs'):
                if f not in e: errs.append(f'{eid}: hold missing "{f}"')
        for label, m in media_targets(eid, e):
            md = m.get('media')
            if not md: errs.append(f'{eid} [{label}]: no "media" (use {{"frames":[],"match":"missing","note":"..."}} for a gap)'); continue
            if md.get('match') not in ('exact', 'close', 'missing'): errs.append(f'{eid} [{label}]: media.match must be exact, close or missing')
            for fr in md.get('frames', []):
                if not os.path.exists(os.path.join(APP, fr)) and fr not in REMOTE: errs.append(f'{eid} [{label}]: file not found {fr}')
            if md.get('match') == 'close' and not md.get('note'): errs.append(f'{eid} [{label}]: a "close" match needs a note saying what differs')
    if not quiet:
        print('\n'.join(errs) if errs else 'plan.json OK')
    return errs

def cmd_list(p, gaps_only=False):
    for eid, e in p['exercises'].items():
        for label, m in media_targets(eid, e):
            md = m.get('media', {}); st = md.get('match', '?')
            if gaps_only and st != 'missing': continue
            print(f'{eid:16} {label:14} {st:8} {m.get("name", e.get("name"))}')

def cmd_add_media(p, args):
    import argparse
    ap = argparse.ArgumentParser(prog='add-media'); ap.add_argument('ex'); ap.add_argument('rung'); ap.add_argument('imgs', nargs='+')
    ap.add_argument('--match', default='exact', choices=['exact', 'close']); ap.add_argument('--note'); ap.add_argument('--source', default='')
    a = ap.parse_args(args)
    from PIL import Image
    e = p['exercises'][a.ex]
    target = dict((lbl, m) for lbl, m in media_targets(a.ex, e)).get(a.rung)
    if target is None: sys.exit(f'No rung "{a.rung}" on {a.ex}. Options: ' + ', '.join(l for l, _ in media_targets(a.ex, e)))
    slug = re.sub(r'[^a-z0-9]+', '-', f'{a.ex}-{a.rung}'.lower()).strip('-')
    frames = []
    for i, src in enumerate(a.imgs):
        out = f'media/{slug}-{i}.jpg'
        im = Image.open(src).convert('RGB'); im.thumbnail((640, 640)); im.save(os.path.join(APP, out), quality=80, optimize=True)
        frames.append(out)
    md = {'frames': frames, 'match': a.match, 'source': a.source}
    if a.note: md['note'] = a.note
    target['media'] = md
    if a.source and not any(c['source'] == a.source for c in p.get('credits', [])):
        p.setdefault('credits', []).append({'source': a.source, 'url': '', 'license': 'fill in'})
        print('Added a credits entry: fill in its url and license in plan.json')
    save(p); print('Saved', frames)

def cmd_sheet(args):
    from PIL import Image, ImageDraw
    out, imgs = args[0], args[1:]
    W = 300; ims = []
    for f in imgs:
        im = Image.open(f).convert('RGB'); im.thumbnail((W, W)); ims.append((os.path.basename(f), im))
    H = max(i.height for _, i in ims) + 20
    s = Image.new('RGB', (W * min(3, len(ims)), H * ((len(ims) + 2) // 3)), 'white'); d = ImageDraw.Draw(s)
    for k, (n, im) in enumerate(ims):
        x, y = (k % 3) * W, (k // 3) * H; s.paste(im, (x, y + 18)); d.text((x + 4, y + 3), n, fill='red')
    s.save(out); print('wrote', out)

def cmd_bump():
    sw = os.path.join(APP, 'sw.js'); t = open(sw).read()
    m = re.search(r"VERSION = 'catapp-(\d+)'", t); n = int(m.group(1)) + 1
    open(sw, 'w').write(t.replace(m.group(0), f"VERSION = 'catapp-{n}'")); print('service worker version ->', n)

if __name__ == '__main__':
    if len(sys.argv) < 2: print(__doc__); sys.exit(0)
    c, rest = sys.argv[1], sys.argv[2:]
    if c == 'validate': sys.exit(1 if validate(load()) else 0)
    elif c == 'list': cmd_list(load())
    elif c == 'gaps': cmd_list(load(), True)
    elif c == 'add-media': cmd_add_media(load(), rest)
    elif c == 'sheet': cmd_sheet(rest)
    elif c == 'bump': cmd_bump()
    else: print(__doc__); sys.exit(1)
