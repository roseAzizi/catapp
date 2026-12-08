---
name: catapp-plan-editor
description: Change the catapp workout app's plan (exercises, rungs, sets, reps, timers, schedule) or add and verify exercise pictures. Use for any edit to app/plan.json or app/media.
---

# Editing the catapp plan

Read `instructions.md` in the project root first. It has the full plan.json reference.

## Steps for any plan change

1. Make sure you know exactly what the person wants changed. If the request could change the
   training itself (sets, reps, exercises, progression) and is ambiguous, ask before editing.
2. Read the current exercise: `python3 tools/plan_tool.py list`, or the MCP tool `get_exercise`.
3. Edit with the MCP tools (`patch_exercise`, `put_exercise`, `put_session`, `put_schedule`),
   which validate before saving, or edit `app/plan.json` by hand.
   - Keep ids stable. Append new rungs at the end where possible.
   - Every rung, alternative and task needs a `media` object, even if `match` is `missing`.
4. `python3 tools/plan_tool.py validate` until it prints `plan.json OK`.
5. `python3 tools/plan_tool.py bump` so the phone picks up the change.
6. Run the app locally (`cd app && python3 -m http.server 8765`), view it at 375 x 812, and click
   through the changed exercise: rung chips, set logging, timers.
7. Redeploy `app/` to the same URL. Tell the person to open the app once while online.

## Steps for adding pictures

1. `python3 tools/plan_tool.py gaps` (or MCP `list_media_gaps`, with `include_close` to also
   improve close matches).
2. Search for openly licensed media (public domain, CC0, CC BY, CC BY-SA). Note the source URL and licence.
3. Download candidates into a scratch folder, never straight into `app/media`.
4. Make a contact sheet: `python3 tools/plan_tool.py sheet /tmp/sheet.png img1.jpg img2.jpg` and
   **look at it**. Check the body position matches the cue word for word: equipment, which joint
   bends, arm positions, on the floor vs on a bench. Reject anything that shows a different movement.
5. Add it: `python3 tools/plan_tool.py add-media EX_ID RUNG start.jpg end.jpg --match exact --source "Wikimedia Commons"`
   (`RUNG` is 1-based, `alt:<id>`, or `task`). Use `--match close --note "..."` when a detail differs.
6. Fill in the new `credits` entry's url and licence in plan.json, validate, bump, test, redeploy.
7. Tell the person which moves got pictures and which still have none. Do not use a poor match to fill a gap.

## Adding a timer

- Warm-up task: set `seconds` on the task.
- Strength rung that is held for time: on that rung set `"type": "time"` and
  `"seconds": {"start": 20, "step": 5, "max": 60}`.
- Stretches are always timed by `seconds` and `levels`.
