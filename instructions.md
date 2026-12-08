# catapp: instructions for changing the app

catapp is a personal iPhone home screen web app (a PWA): a workout guide and tracker for the
"4-Day Strength + Flexibility Plan", plus a period tracker. It is built for an iPhone 13 mini
(375 x 812 points, notch and home indicator safe areas, one-handed use). There is no server,
no account and no internet use after install. All logged data stays in the phone's
`localStorage`.

**Read this whole file before changing anything.** Most changes only touch `app/plan.json`.

## Folder layout

```
instructions.md            this file
.mcp.json                  registers the plan MCP server for Claude Code
.claude/skills/catapp-plan-editor/SKILL.md   step-by-step skill for plan and media changes
tools/plan_tool.py         CLI: validate, list, gaps, add-media, sheet, bump
tools/mcp_server.py        MCP server (stdio, stdlib only) wrapping the same operations
app/                       everything the phone downloads (deploy this folder as the site root)
  index.html  styles.css  app.js   the app (vanilla JS, no build step)
  plan.json                the workout plan: sessions, exercises, ladders, timers, pictures
  sw.js                    offline cache; bump VERSION after every change
  manifest.webmanifest     home screen name, colours and icons
  img/                     cat drawing (cat.svg) and app icons
  media/                   exercise pictures (JPG frames, about 640 px wide)
```

## Golden rules

1. **The plan document is the source of truth.** The content of `plan.json` must match the
   plan the person agreed to.
   Do not invent exercises, sets, reps or rest times. If a change is unclear, ask the person.
2. **Never change the meaning of existing ids** (`pullup`, `st-hamstring`, ...). Logged history
   and progress are stored by id. Add a new id for a new exercise; renaming the `name` is fine.
   Reordering or deleting rungs shifts saved rung numbers, so add new rungs at the end where you can.
3. **Pictures must be accurate.** Look at every frame yourself before adding it. If it is the
   right movement but differs in a detail (equipment, a band instead of a towel), use
   `"match": "close"` with a note that says what differs. If nothing accurate exists, leave
   `"match": "missing"` with a note. A wrong picture is worse than none.
4. **Prefer openly licensed media** (public domain, CC0, CC BY, CC BY-SA) and add a `credits`
   entry for every new source.
5. **After any change:** run `python3 tools/plan_tool.py validate`, then
   `python3 tools/plan_tool.py bump`, then redeploy `app/`. Without the bump, the phone keeps
   showing the old cached version.
6. **Private data never leaves the phone.** Do not add analytics, network calls, fonts or
   images from other sites, or anything that sends logs anywhere.

## plan.json reference

Top level:

| key | meaning |
|---|---|
| `schemaVersion` | 1 |
| `title`, `units` | plan name; `lb` |
| `schedule` | `cycle`: session ids in order (the app shows the next one each time a session is finished). `optional`: session offered on rest days. `noBackToBack`: sessions that must not happen on consecutive days (the app suggests rest or the optional session instead). `note`: shown on Today. |
| `rules`, `firstWeek`, `stretchRule` | text shown in "How it works" |
| `sessions` | `{id: {title, minutes, blocks: [...]}}` |
| `exercises` | `{id: exercise}` |
| `credits` | `[{source, url, license}]`, plus `work, author, licenseUrl` for a single photo (needed for CC BY / BY-SA). Shown with links in Settings > About |

A **block** is `{id, title, subtitle?, style, rest?, items: [exercise ids]}`. Styles:

- `checklist`: tick-off rows (warm-ups). Items should be `task` exercises.
- `superset`: alternate one set of each item, rest `rest` seconds after each set. Items must be `ladder`.
- `circuit`: same as superset but meant for 3 or more items (the core trio).
- `holds`: stretch cards with hold timers. Items are `hold` exercises (tasks also work).

**Exercise kinds**

`task` (warm-up move):
```json
{"name": "Dead bug", "kind": "task", "cue": "...", "seconds": 30, "media": {...}}
```
Use `"count": "10 reps"` instead of `seconds` for counted moves. `seconds` gives a timer button.

`ladder` (strength exercise with progression rungs):
```json
{"name": "Squat", "group": "1B", "kind": "ladder", "type": "reps", "sets": 3, "reps": [5, 8], "rest": 90,
 "perSide": false, "note": "shown on rung 1",
 "rungs": [
   {"name": "Goblet squat", "cue": "...", "media": {...},
    "load": {"label": "Dumbbell", "unit": "lb", "direction": "up", "step": 5, "switchAt": 40, "start": 45, "optional": false},
    "warmupSet": "text", "final": true}
 ],
 "alternatives": [{"id": "dip-alt-ohp", "name": "...", "cue": "...", "media": {...}, "load": {...}}]}
```
- Progression (in `applyProgress` in app.js): when every set reaches `reps[1]`, the app adds
  `load.step` (or moves to the next rung once `load >= switchAt`, or if the rung has no load).
  `direction: "down"` means assistance that goes down. `start` is the load a rung starts at
  (45 = empty barbell). `optional: true` means bodyweight first, weight later.
- A **timed rung** (like the plank): add `"type": "time", "seconds": {"start": 20, "step": 5, "max": 60}`
  to that rung. The set button then offers a countdown timer; the app adds `step` seconds each
  workout and moves up a rung when every set reaches `max`.
- Target for each workout: last time's reps + 1 (capped at `reps[1]`), or the same numbers again
  if a set was missed, exactly as the plan's rules say.

`hold` (stretch):
```json
{"name": "Hamstrings", "kind": "hold", "target": "Hamstrings", "holds": 2, "seconds": 30, "perSide": true,
 "levels": [30, 45, 60], "fixed": false, "rungs": [{"name": "...", "cue": "...", "media": {...}}]}
```
Each hold is a timer bubble. "Felt easy" moves the hold to the next `levels` value, then to the next rung
back at 30 s. `fixed: true` means no ladder (cool-down stretches, child's pose).

**Media** (on every rung, alternative and task):
```json
{"frames": ["media/goblet-squat-0.jpg", "media/goblet-squat-1.jpg"], "match": "exact|close|missing",
 "note": "what differs, or a tip", "source": "free-exercise-db"}
```
Frames play in a loop like a slow GIF (1.3 s each), so put them in movement order (start, end).
One frame is fine for holds. Animated GIFs also work as a single frame. Video is not supported yet;
if you add it, keep files small (under about 1 MB) because everything is cached offline on the phone.

## The character (default name "Creature")

The start button shows a simple creature whose look follows a **power** score from 0 to 100
(stages: Exhausted, Weak, Okay, Strong, Mighty). `petState()` in app.js recomputes it from the logs
every time, starting at `pet.start` on the first day the app was used (`startDate`):

- Each plan workout: `+workout`, plus `streakBonus` per workout already in the current streak (capped at `streakBonusMax`).
- Each "other activity" (jog, walk...): `+altActivity`, but never above `altCap`. It keeps the streak alive but doesn't grow it.
- Each week (Mon-Sun) has `restDaysPerWeek` free empty days (the plan's 3 rest days; the first partial week gets a fair share).
  Every empty day past that is a skip: `-(skip + skipEscalate x (skips in a row - 1))`, capped at `skipMax`, and the streak resets.
- Today is never counted as a skip until it's over.

All these numbers live in `plan.json` under `"pet"`, together with the stage thresholds and the list of
other activities. The drawing is `creatureSVG()` in app.js (the default `img/cat.svg` is the "okay" look, used for the icon).
The person can rename the character and replace the picture in Settings.

Weak and Exhausted are drawn to look very sad on purpose (drooping ears, frown, tears; Exhausted adds a
rain cloud and a puddle). The person asked for this so a skipped week feels guilty.

**Talking.** The speech bubble on Today comes from `talkPools()` / `creatureLine()` in app.js. Lines depend on
the stage, streak, days since the last workout, today's status, a period day, the local time, weekday,
season, moon phase (computed offline), fixed holidays, Christmas countdown and days together. A new line is
picked when the app opens, when the bubble or the creature is tapped, and now and then while Today is open.
It uses no internet and no location: keep it that way (weather would need both).

## Common changes

- **Change sets, reps or rest:** edit the exercise (`sets`, `reps`, `rest`) or the block `rest`.
- **Add a progression rung:** append to `rungs`, with media. Keep existing rungs in place.
- **Add a timer to something:** tasks get `seconds`; ladder rungs get `type: "time"` + `seconds`; holds are always timed.
- **Add a new day type:** add a session, then add its id to `schedule.cycle`.
- **Fill a picture gap:** `python3 tools/plan_tool.py gaps`, find an openly licensed image,
  check it, make a contact sheet with `plan_tool.py sheet`, look at it, then
  `plan_tool.py add-media EX_ID RUNG start.jpg end.jpg --match exact --source "Name"`.
- **Swap the cat:** the person can pick their own cat photo in Settings. The drawn default is `app/img/cat.svg`.

## Exercise pictures: where they came from

Most pictures are from **free-exercise-db** (https://github.com/yuhonas/free-exercise-db),
which is published under the Unlicense (public domain dedication). Its photos appear to have
come originally from an older commercial exercise site, so treat the licence claim with some
caution if the app is ever shared beyond personal use.

Sphinx, cobra and the free squat hold come from Wikimedia Commons. They are listed in
`app/remote-media.json` and downloaded by the Pages workflow at deploy time (the build
machine used here could not reach Wikimedia directly); `tools/fetch_remote_media.py` does it.
You can also add pictures straight into `app/media` with `plan_tool.py add-media`.

Known gaps (no accurate open picture found yet, shown with a text description in the app):
squat sky reaches, assisted dip machine, rack chest stretch (cool-down and all 3 stretch rungs),
rack lat stretch, couch stretch, pigeon (bench and floor), frog stretch, deep squat hold on a rack,
bench prayer stretch (both). Run `plan_tool.py gaps` for the live list.
Good places to look: Wikimedia Commons (yoga pose photos for sphinx, cobra, pigeon, frog,
malasana), wger.de exercise images (CC BY-SA), everkinetic (CC BY-SA, strength only).

## Running and testing

```
cd app && python3 -m http.server 8765      # then open http://localhost:8765
```
Test at 375 x 812 (Chrome devtools "iPhone 12 mini" or similar). Check: Today screen, starting a
strength day, logging a set (rest timer appears and names the next set), timed plank, a stretch hold
timer, Finish (level-ups listed), Calendar, Progress, Cycle. No console errors.

## Deploying and updating the phone

The repo deploys `app/` to GitHub Pages automatically on every push to `main`
(`.github/workflows/pages.yml`).

The phone needs the `app/` folder served over HTTPS once (Safari > Share > Add to Home Screen).
After that it runs offline. To ship a change: validate, bump, redeploy `app/`, then open the app
on the phone while online; it fetches the new version in the background and uses it on the next launch.
Keep the same URL: data is tied to the site's address, so a new URL starts with empty data
(use Settings > Save backup first, then Restore on the new address).

## Data model (localStorage key `catapp.v1`)

```
{ v, queueIndex, startDate, logs: [{id, date, session, startedAt, finishedAt, entries: {exId: {...}}}]
         (session "alt" = other activity: {activity, minutes}),
  progress: {exId: {rung, alt, load, loadFor, lastSets, lastKey, lastLoad, lastTarget, level}},
  draft (workout in progress), paused, period: {days: {"YYYY-MM-DD": {flow, symptoms, mood, note}}},
  settings: {fertility, catPhoto, petName} }
```
Backups (Settings > Save backup) are this object as JSON. If you change its shape, keep reading
old backups.
