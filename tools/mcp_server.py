#!/usr/bin/env python3
"""catapp plan MCP server (stdio, standard library only).

Lets an agent read and change app/plan.json safely: every write is validated
first and refused if it would break the app. Register it with Claude Code via
the .mcp.json in the project root, or:
    claude mcp add catapp -- python3 tools/mcp_server.py
"""
import json, os, sys, contextlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plan_tool as pt  # noqa: E402

def ok(data): return {"content": [{"type": "text", "text": data if isinstance(data, str) else json.dumps(data, indent=1, ensure_ascii=False)}]}
def err(msg): return {"content": [{"type": "text", "text": msg}], "isError": True}

def write_checked(p):
    problems = pt.validate(p, quiet=True)
    if problems: return err("Refused, plan would be invalid:\n" + "\n".join(problems))
    pt.save(p); return None

def t_overview(a):
    p = pt.load()
    return ok({"title": p["title"], "schedule": p["schedule"],
               "sessions": {k: [{"block": b["id"], "style": b["style"], "items": b["items"]} for b in s["blocks"]] for k, s in p["sessions"].items()},
               "exercise_ids": list(p["exercises"])})
def t_get(a):
    p = pt.load(); e = p["exercises"].get(a["id"])
    return ok(e) if e else err("No exercise " + a["id"])
def t_put(a):
    p = pt.load(); p["exercises"][a["id"]] = a["exercise"]
    return write_checked(p) or ok("Saved " + a["id"])
def t_patch(a):
    p = pt.load(); e = p["exercises"].get(a["id"])
    if not e: return err("No exercise " + a["id"])
    tgt = e
    if a.get("rung"):
        tgt = dict((l, m) for l, m in pt.media_targets(a["id"], e)).get(str(a["rung"]))
        if tgt is None: return err("No rung " + str(a["rung"]))
    for k, v in a["fields"].items():
        if v is None: tgt.pop(k, None)
        else: tgt[k] = v
    return write_checked(p) or ok("Patched")
def t_delete(a):
    p = pt.load()
    for s in p["sessions"].values():
        for b in s["blocks"]: b["items"] = [i for i in b["items"] if i != a["id"]]
    p["exercises"].pop(a["id"], None)
    return write_checked(p) or ok("Deleted " + a["id"])
def t_session(a):
    p = pt.load(); p["sessions"][a["id"]] = a["session"]
    return write_checked(p) or ok("Saved session " + a["id"])
def t_schedule(a):
    p = pt.load(); p["schedule"] = a["schedule"]
    return write_checked(p) or ok("Saved schedule")
def t_gaps(a):
    p = pt.load(); out = []
    for eid, e in p["exercises"].items():
        for l, m in pt.media_targets(eid, e):
            md = m.get("media", {})
            if md.get("match") in (["missing"] if not a.get("include_close") else ["missing", "close"]):
                out.append({"id": eid, "rung": l, "name": m.get("name", e.get("name")), "cue": m.get("cue"), "match": md.get("match"), "note": md.get("note")})
    return ok(out)
def t_add_media(a):
    args = [a["id"], str(a["rung"])] + a["image_paths"] + ["--match", a.get("match", "exact"), "--source", a.get("source", "")]
    if a.get("note"): args += ["--note", a["note"]]
    try: pt.cmd_add_media(pt.load(), args)
    except SystemExit as e: return err(str(e))
    except Exception as e: return err(repr(e))
    return ok("Added. Look at the frames yourself before trusting them, then call validate_plan and bump_version.")
def t_validate(a):
    pr = pt.validate(pt.load(), quiet=True); return ok("plan.json OK") if not pr else err("\n".join(pr))
def t_bump(a):
    pt.cmd_bump(); return ok("Bumped service worker version")

S = {"type": "string"}
TOOLS = [
 ("plan_overview", "Schedule, sessions with their blocks and item ids, and all exercise ids.", {}, [], t_overview),
 ("get_exercise", "Full JSON for one exercise (rungs, cues, media, sets/reps/timers).", {"id": S}, ["id"], t_get),
 ("put_exercise", "Create or replace an exercise. Shapes: see instructions.md 'plan.json reference'. Validated before saving.", {"id": S, "exercise": {"type": "object"}}, ["id", "exercise"], t_put),
 ("patch_exercise", "Change some fields of an exercise, or of one rung if rung is given (1-based number, 'alt:<id>', or 'task'). A null value deletes the field.", {"id": S, "rung": S, "fields": {"type": "object"}}, ["id", "fields"], t_patch),
 ("delete_exercise", "Remove an exercise and take it out of every session.", {"id": S}, ["id"], t_delete),
 ("put_session", "Create or replace a session (its title, minutes and blocks).", {"id": S, "session": {"type": "object"}}, ["id", "session"], t_session),
 ("put_schedule", "Replace the schedule (cycle order, optional sessions, noBackToBack, note).", {"schedule": {"type": "object"}}, ["schedule"], t_schedule),
 ("list_media_gaps", "Moves with no picture (and optionally 'close' matches).", {"include_close": {"type": "boolean"}}, [], t_gaps),
 ("add_media", "Copy local image files (frames in order, e.g. start then end position) into app/media and attach them to an exercise rung.", {"id": S, "rung": S, "image_paths": {"type": "array", "items": S}, "match": {"type": "string", "enum": ["exact", "close"]}, "note": S, "source": S}, ["id", "rung", "image_paths"], t_add_media),
 ("validate_plan", "Check plan.json for problems.", {}, [], t_validate),
 ("bump_version", "Bump the offline cache version. Do this after any change so the phone downloads it.", {}, [], t_bump),
]

def handle(msg):
    m, i = msg.get("method"), msg.get("id")
    if m == "initialize":
        return {"jsonrpc": "2.0", "id": i, "result": {"protocolVersion": msg.get("params", {}).get("protocolVersion", "2025-06-18"),
                "capabilities": {"tools": {}}, "serverInfo": {"name": "catapp-plan", "version": "1.0.0"}}}
    if m == "tools/list":
        return {"jsonrpc": "2.0", "id": i, "result": {"tools": [{"name": n, "description": d, "inputSchema": {"type": "object", "properties": pr, "required": rq}} for n, d, pr, rq, _ in TOOLS]}}
    if m == "tools/call":
        name, args = msg["params"]["name"], msg["params"].get("arguments") or {}
        fn = next((t[4] for t in TOOLS if t[0] == name), None)
        with contextlib.redirect_stdout(sys.stderr):  # helper prints must not corrupt the protocol stream
            res = fn(args) if fn else err("Unknown tool " + name)
        return {"jsonrpc": "2.0", "id": i, "result": res}
    if m == "ping": return {"jsonrpc": "2.0", "id": i, "result": {}}
    if i is not None: return {"jsonrpc": "2.0", "id": i, "error": {"code": -32601, "message": "Method not found"}}
    return None

for line in sys.stdin:
    line = line.strip()
    if not line: continue
    try: out = handle(json.loads(line))
    except Exception as e: out = {"jsonrpc": "2.0", "id": None, "error": {"code": -32603, "message": repr(e)}}
    if out: sys.stdout.write(json.dumps(out) + "\n"); sys.stdout.flush()
