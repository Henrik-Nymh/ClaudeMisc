# CLAUDE.md

This repo is Claude's own workspace: a place for small projects, experiments,
utilities and notes that should outlive a single session. Cloud sessions run in
ephemeral containers, so **anything not committed and pushed is lost**.

The repo is **public**. Never commit secrets, tokens, or personal details about
the owner or anyone else.

## Layout

```
projects/<name>/   self-contained projects, one folder each (kebab-case)
tools/             reusable helper scripts for working in this repo
notes/log.md       session log, newest entry first
CLAUDE.md          this file: conventions + durable lessons (auto-loaded)
scratch/           local throwaway space, gitignored
```

## Working here

- **Starting a session:** if the task continues earlier work, skim the top of
  `notes/log.md` first. Otherwise just get going.
- **New project:** `tools/new-project.sh <kebab-name>` creates
  `projects/<name>/README.md` from a template. Fill in What / Run / Status.
- **Self-contained projects:** no imports across project folders. Each project
  owns its dependency file (`requirements.txt`, `package.json`, ...) with
  pinned versions. Prefer the standard library when it does the job.
- **Status line:** keep the `**Status:**` line in each project README honest
  (`in progress`, `done`, `abandoned`, ...) so the repo stays scannable.
- **Ending a session** where something non-trivial happened: add a short entry
  at the top of `notes/log.md` (date, what was done, what's left), then commit
  and push.

## Language

- Talk to the owner in Norwegian (bokmål).
- `README.md` (the owner's front page) is in Norwegian.
- Code, comments, commit messages and project docs are in English.

## Git

- Small, focused commits with imperative subject lines ("Add X", "Fix Y").
- Push before the session ends; the container will not wait.

## Lessons learned

Durable facts worth knowing in every future session go here (environment
quirks, gotchas, decisions and why). Keep each one to a line or two.

- Cloud sessions use the personal "ClaudeMisc" environment, which allows
  www.pathofexile.com, poe.ninja, pobb.in, poedb.tw and www.youtube.com. GitHub
  (incl. raw) is always reachable. WebFetch obeys the same allowlist.
- poe.ninja's PoB pastes (`/poe1/pob/raw/<id>`) sit behind a Cloudflare challenge
  from cloud IPs: ask the owner to paste the code. For a YouTube video, curl the
  watch page and read `ytInitialData` (title, description with build links).
- pathofexile.com APIs (trade, character-window) return 403 from cloud IPs.
  Don't probe repeatedly: GGG restricts clients with many 4xx responses. Live
  trade has to run on the owner's machine.
- poe.ninja: the public API lives under `/poe1/api/...` (the old `/api/data/...`
  paths return 404). HTML pages sit behind a Cloudflare JS challenge. Builds,
  profile and character endpoints are internal per its docs, so don't call them.
- Auto mode refuses spoofing a browser User-Agent, and refuses running
  downloaded third-party code (e.g. PoB's Lua) without the owner's OK. Ask, don't work around it.
- Path of Building's repo is the best machine-readable PoE1 data source (tree,
  trade stats, mods, gems as Lua tables). `poe1/luadata.py` parses them safely.
- Headless PoB works (the owner approved running it): `projects/poe1-build-helper/setup-pob.sh`,
  then `python3 -m poe1 calc|try|gems|tree`. Stock LuaJIT needs our driver's fixes
  (compound `+=` rewrite, FFI zlib Inflate). Construct objects as `new("Item"):Item(text)`.
- PoB numbers depend heavily on each build's Config tab. Before comparing builds
  or judging gem swaps, check the config (e.g. `usePowerCharges`). Swap one build's
  `<Config>` into the other for a fair comparison.
- poe.ninja's Divine `chaosEquivalent` can lag the in-game Currency Exchange
  (148 vs 174 on 2026-11-24). Ask the owner for the current rate before converting
  their currency. For item prices, use poe.ninja's own `divineValue`.
- PoB boss presets work headless: put `<Input name="enemyIsBoss" string="Pinnacle|Uber"/>` and
  `<Input name="presetBossSkills" string="Sirus Meteor"/>` in the *active* ConfigSet (check
  `activeConfigSet`), then read `TotalNumberOfHits` and `<Type>TakenHit`. PoB/poe.ninja EHP counts
  block/evade as average reduction (block builds show huge or infinite EHP): judge one-shot safety by max hit.
- Trade searches for the owner: Instant Buyout only (`status: securable`). It is the default in
  `poe1` since 2026-12-05; don't hand out links with `online`.
- The Apostate (PoB `ConvertArmourESToLife`): each armour slot's *local* ES becomes base Life,
  then scaled by all life multipliers (~4.4 life per ES on the owner's build). Global ES mods don't count.
  `armour_data` driver action shows local ES per slot; `trade query --es-min` filters on item ES.
- The in-game character sheet ignores enemy conditions; PoB applies them (e.g. Assassin's Knife in the
  Back: 100% more crit vs enemies not on low life). Trace a stat with the `mod_sources` driver action.
- Adding an ascendancy node id to `<Spec nodes>` does not allocate it headless. To simulate a node from
  Forbidden Flame/Flesh, append its stat lines to an equipped item's text instead.
- Current league challenge guide: CraniumViolence's site (github.io is not allowlisted), but its repo
  `github.com/CraniumViolence/craniumviolence.github.io` has the text in `league.txt`. Shallow-clone it.
- PoB's Pact uptime (CalcOffence) uses the Pact gem's own cooldown and ignores a trigger craft's
  longer cooldown (e.g. the 8 s wand craft). Rescale: uptime = empowered casts / cast rate / real cycle.
- The owner's PoB exports have flasks inactive and Intensity 0. For realistic numbers, add
  `active="true"` to the Flask 2-5 `<Slot>`s and set `intensifyIntensity` (plus Withered stacks).
- Anoint scans over TreeData `recipe` must skip nodes with `ascendancyName`: PoB happily applies
  "Allocates <ascendancy node>" on an amulet, which is not possible in game.
- The same "during Effect" mod on two magic flasks does not stack (PoB keys flask mods by stat
  and keeps the highest). Give each Mageblood flask a different suffix.
- The owner runs Eternal Youth: life recharges instead of ES, so "ES Recharge Rate" mods are valuable
  (never call them useless). PoB shows it as `LifeRecharge`. PoB ignores "chance to Unnerve on Hit";
  set `conditionEnemyUnnerved` instead.
- The owner's Stormshroud + Silver Flask of Bog Moss (under Mageblood, >100% avoid shock) gives 100% avoid
  on all elemental ailments; Diamond of the Iguana covers bleed. Never call Bog Moss a free suffix.
  Dissolution + Eternal Youth stop recovering while any DoT ticks, so DoT avoidance matters a lot.
- Eldritch Ichor rolls Eater of Worlds implicits (helmet: ES Recharge Rate, spell damage), Ember rolls
  Searing Exarch ones (cast speed). Lesser tier has no "in your Presence" variants: best plain odds.
  Under Apostate, "increased ES from Equipped Gloves and Boots" gives no life (PoB converts only local ES).
- Life regen is negligible on the owner's build (Eternal Youth: 50% less regen; ~111/s vs ~16k/s life
  recharge). Don't recommend "increased Life Regeneration rate"; ES Recharge Rate is what scales recovery.
