# Badges and gamification for Jump

A strategy for badges, goals and streaks in Jump, the ankle-worn jump rope tracker. It covers what to build first, what to leave for later and what never to build.

Written 2026-12-21. Status: proposal. Nothing here is built yet.

Each claim carries a tag, the same way `docs/jump-rope-skills.md` does:

- **[S]** stated in the cited source.
- **[C]** computed by us from numbers in a source or in the app (the calculation is shown).
- **[E]** our judgement. No source says it.

Sources are numbered `[n]` and listed at the end.

---

## 1. Recommendation

1. **Build around consistency, with badges on top.** The base is a **weekly goal of jump days**: the person picks 2 to 5, and the default is 3. A **weekly streak** sits on top of it, and **rest passes** let it survive a missed week. There is no daily streak. Habits come from showing up regularly, and one miss doesn't undo them [3][4] [S]. A broken streak makes people quit, and slack in the goal keeps them going [5][6] [S]. Jump rope coaches also advise beginners against jumping every day [38] [S] (vendor advice).
2. **Grow the 3 badges into about 40, in families with tiers** (bronze, silver, gold), using numbers the app already saves for every session. Always show **"Next up"**: the 3 locked badges closest to done, each with its progress bar. People push harder as a reward gets close, and they ease off once they have it [17][18] [S]. So there should always be a next badge in view.
3. **Compare people only with their own past.** Show new personal bests, and second-best results too, in the coach card and in History. Leaderboards wait. Feeling more capable is what keeps people exercising [13][14] [S]. A badges and leaderboard setup lowered motivation over a 16-week course [16] [S].
4. **Let the coach carry the rewards.** Badge progress, records and the weekly goal become lines in the Today coach card. Positive feedback raised both interest and free-time activity in 128 experiments [26] [S]. The coach card already rotates messages and the owner likes it. Nothing says "streak at risk" or tries to make the person feel guilty [32] [S].
5. **Build the health rules in from day one.** Never reward landing force or jump height. Cap the per-session badges at 2,000 jumps and 10 double unders. The weekly goal tops out at 5 days, and the coach suggests rest when someone jumps a 6th day [E], based on [30][38].
6. **Release in waves and hold some surprises back.** v1 uses only data the app already has. v2 adds skills, hidden badges and sharing, and v3 adds a badge for each new skill as it is trained. A badge's appeal fades with use, so new waves and a few hidden badges keep it fresh [27][1] [S].
7. **v1 needs no server change and no new session data.** Badges stay as `id → unlock time`, and the server already merges any id by its earliest date (`syncProfile` in `cloud.js`, `putProfile` in `api.go`). The weekly goal is one more field in the profile, which already syncs as free-form JSON.

---

## 2. What gamification can and can't do

- **It helps, modestly.** A meta-analysis pooled 16 randomized trials of gamified physical activity programmes with 2,407 people. It found a small-to-medium effect (Hedges g = 0.42). About 14 weeks after the programmes ended, the effect was smaller (g = 0.15) but still there [1] [S].
- **Badges move some people a lot and most people little.** In a two-year field experiment, adding badges raised activity on a trading site [28], and badges steered what people did on Stack Overflow [19] [S]. A later re-analysis found that only about 20% of Stack Overflow users changed what they did to earn badges, and "the majority of users remain apathetic toward badges" [20] [S].
- **The design matters more than the presence of a game.** In the STEP UP trial (602 adults, 24 weeks), every game arm raised steps. After the game was switched off, only the competition arm stayed above the control group [2] [S]. Its points reset every week: each week started at 70 points, and each missed day cost 10 [2] [S].
- **For Jump:** treat badges as seasoning on a good weekly habit loop, not as the engine [E].

---

## 3. Principles

| # | Principle | Evidence | What it means for Jump |
|---|---|---|---|
| P1 | **Reward showing up, not going hard.** | Among 111 new gym members, at least 4 sessions a week for 6 weeks was the minimum to form an exercise habit, and consistency was the best predictor [3] [S]. In a habit study, missing one chance "did not materially affect" habit formation [4] [S]. Strava's Local Legend goes to whoever does a segment most often in 90 days, "regardless of pace" [11] [S]. | The main loop is jump days per week. Most badge families grow by coming back (lifetime totals, streak weeks), not by one hard session [E]. |
| P2 | **Make streaks weekly and forgiving.** | Showing people an intact streak raises later engagement, and a broken one makes them drop off. The effect is weaker when the streak can be repaired [5] [S]. In a step-goal study, goals with 2 skip days a week were met up to 40% more often. After a miss, people got back on track on 55% of the following days, against 37% with a strict 7-day goal [6] [S]. Duolingo says a broken streak "can feel quite demotivating". Allowing 2 streak freezes raised its daily learners by 0.38% [7] [S]. Strava's streak is weekly: any activity of 60 s or more from Monday to Sunday counts [10] [S]. Apple lets people pause their rings for up to 90 days without breaking a streak [9] [S]. | Use a weekly streak of goal weeks with rest passes. A missed week uses a pass automatically. After a real break, show "new streak, best was 9 weeks", never "streak lost" [E]. |
| P3 | **Compare people with their own past.** | Self-determination theory says motivation grows from competence, autonomy and relatedness [13] [S]. In exercise studies, feeling competent and intrinsic motives predict participation, and intrinsic motivation predicts long-term adherence [14] [S]. Goals that adapted to each person's recent steps declined more slowly over 4 months than a fixed 10,000-step goal [15] [S]. Strava keeps your top three all-time efforts and flags them [12] [S]. | Personal records, second-best results, and goals the person sets. No "faster than 80% of jumpers" [E]. |
| P4 | **Always show the next step.** | Coffee-shop customers given a 12-stamp card with 2 stamps already filled finished faster than those with a blank 10-stamp card [17] [S]. On Stack Overflow, activity rose just before a badge and was lower afterwards [18] [S]. Peloton challenges have bronze, silver and gold tiers [21]. Garmin badges level up each time they are earned again [23] [S]. | Tiers in every family, plus "Next up" with progress bars. A new tier's progress starts from what the person already has [E]. |
| P5 | **Make most badges expected and informative, and add a few surprises.** | Children who drew for a promised award later drew less in free time. Those who got the same award unexpectedly did not [25] [S]. Across 128 studies, expected tangible rewards undermined free-choice motivation, and positive feedback raised it [26] [S]. | Badges should read as "you can now do X", like a skill certificate, not as payment. Add 3 hidden badges, revealed only when earned [E]. |
| P6 | **Fewer badges that mean something.** | Users of a gamified fitness service rated its enjoyment and usefulness lower the longer they used it, a novelty effect [27] [S]. Fitbit names its lifetime badges after real distances, such as "Penguin March" (70 mi) and "Pole to Pole" (12,430 mi) [29] [S]. | About 40 badges, none for app chores such as opening the app or connecting the band. Names should say what was done [E]. |
| P7 | **Never reward what hurts.** | Novices land harder than experienced jumpers: a tibial peak of 8.7 g against 4.5 g [30] [S]. A double under loads roughly 5 body weights against about 3 for a speed step [30] (the double-under figure is itself an estimate there). Good technique stays 1–2 in off the floor [30] [S]. Vendors tell beginners not to jump every day [38] [S] (vendor advice, weak evidence). In an analysis of 58,881 social media posts about fitness apps, users reported shame and irritation at notifications, and a missed streak was linked to avoiding the app [32] [S]. | No badges for landing g or height. Caps on per-session badges. The weekly goal tops out at 5 days. The coach suggests rest [E]. |
| P8 | **Leave the person in charge.** | Autonomy is one of the three needs in self-determination theory [13] [S]. When Duolingo let one lesson keep a streak instead of a full daily goal, day-14 retention rose 3.3% [8] [S]. Apple lets people set a different goal for each day of the week [9] [S]. | The person picks the weekly goal and can pause the streak (v2). The coach's tone never scolds [E]. |
| P9 | **Work offline and signed out.** | The app's design rule [AGENTS.md]. | Every badge is computed on the phone. Signing in only backs badges up. No badge depends on signing in or on sharing recordings [E]. |

---

## 4. What other apps do

| App | What they do | Take for Jump |
|---|---|---|
| **Apple Fitness** | Daily rings. Perfect Week means the Move goal every day from Monday to Sunday [41], and some challenge awards are limited editions [39]. Rings can be paused for up to 90 days without breaking the award streak, and goals can differ by day of the week [9] [S]. | Pausing and choosing the goal are good. A daily target is not right for jump rope [E]. |
| **Strava** | Weekly streak of at least 1 activity of 60 s or more [10]. Local Legend rewards the most efforts, not the fastest [11]. Best Efforts keeps your top three [12] [S]. | Weekly streak, records against yourself, consistency over speed. |
| **Nike Run Club** | Run Levels by lifetime distance, from Yellow (0–49 km) up to Volt (15,000 km+) [24] [S]. | A lifetime ladder (Family C). A "rope level" later. |
| **Peloton** | Milestones at 1, 10, 25, 50, 75 and 100 classes, then every 50. Daily and weekly streak badges [22]. Monthly challenges with bronze, silver and gold tiers, for example 10, 15 and 20 workouts [21] [S]. | Tiers. Monthly personal challenges (v3). |
| **Fitbit** | Lifetime distance badges with place names: Marathon 26 mi, Penguin March 70 mi, London Underground 250 mi [29] [S]. | Names with real meaning. |
| **Garmin Connect** | Badges with several levels that grow each time they are earned again. A badge for an activity on New Year's Day ("Strong Start"). "Double Duty" for 2 activities in one day [23] [S]. | Tiers, and a New Year badge. Not "2 in a day" (P7). |
| **Duolingo** | Daily streak with up to 2 freezes [7]. Learners with a 7-day streak are "3.6 times more likely to complete their course" [7]. Weekly leagues of 30 people [40] [S]. | Freezes become rest passes. Leagues are skipped: they rank people against strangers (P3). |
| **Jump rope apps** | Crossrope's app lists monthly challenges, jump targets and benchmarks [36]. Tangram's SmartRope app lists daily, weekly and overall worldwide rankings [37] [S]. I found no badge or streak system described in either listing. | Jump has room to lead on fair, health-aware rewards for rope [E]. |

---

## 5. Badge catalogue

### 5.1 Terms

- **Session:** a finished, non-demo session, the same list History shows.
- **Jump day:** a calendar day, in the phone's local time, with at least one session of 100 or more jumps. The bar is low on purpose, like Strava's 60 s [10] and Duolingo's one lesson [8] [E].
- **Week:** Monday to Sunday, like Apple and Strava [9][10] [S].
- **Goal week:** a week with at least the person's goal of jump days (2–5, default 3).
- **Data column:**
  - **Have**: computed from what the phone already stores, namely each session's `summary` (jumps, longestStreak, doubleUnders, bestJpm10s, jumpTimeS, sets, durationS) and `startedAt`.
  - **Goal**: also needs the weekly goal setting.
  - **New**: needs a new number in the session summary.
- **Typical jumper**, used for timings below: a 30-min gym session with the app's 15-min jump goal at about 120/min is ≈1,800 jumps. At 3 sessions a week that is ≈5,400 jumps a week [C].
- ✓ marks the 3 badges that exist today. They keep their ids (`century`, `unbroken50`, `double`), so nobody loses one.

### 5.2 The badges

**A. Getting started**

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| First jumps | Finish a session with at least 1 set | single | A win on the first day [E] | Have |
| Back again | A 2nd jump day within 7 days of the first | single | The second visit is where a habit starts or stops [E] | Have |

**B. Session size** (jumps in one session)

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Century ✓ | 100 | starter | Reachable on day one | Have |
| Five hundred | 500 | bronze | A real workout for a beginner [E] | Have |
| Grand | 1,000 | silver | The round number people quote | Have |
| Two grand | 2,000 | gold | The top tier on purpose: ≈17 min of jumping at 120/min, above the app's own 15-min goal [C]. No tier above it (P7) | Have |

**C. Lifetime jumps** (sum of every session's jumps)

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| 1K | 1,000 | 1 | First rung | Have |
| 10K | 10,000 | 2 | ≈2 weeks for the typical jumper [C] | Have |
| 50K | 50,000 | 3 | ≈9 weeks [C] | Have |
| 100K | 100,000 | 4 | ≈4–5 months [C] | Have |
| Quarter million | 250,000 | 5 | ≈11 months [C]. More tiers (500K, 1M) can come later | Have |

These grow only by coming back, like Nike's levels [24] (P1).

**D. Unbroken** (the longest set in a session, `longestStreak`)

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Unbroken 50 ✓ | 50 in a row | starter | Fewer trips is the skill every jumper feels [E] | Have |
| Unbroken 100 | 100 in a row | bronze | | Have |
| Unbroken 250 | 250 in a row | silver | | Have |
| Unbroken 500 | 500 in a row | gold | | Have |
| Unbroken 1,000 | 1,000 in a row | platinum | ≈8 min without stopping at 120/min [C] | Have |

**E. Double unders**

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Double trouble ✓ | The first double under. For new unlocks: **2 in one session**, because a hard final landing can read as a false double under (README, known misses) | single | The milestone skill for fitness jumpers [E] | Have |
| Double digits | 10 double unders in one session | bronze | The per-session cap: double unders load ≈5 BW [30] | Have |
| Hundred doubles | 100 lifetime | silver | Volume spread over many sessions (P7) | Have |
| Thousand doubles | 1,000 lifetime | gold | | Have |
| Chain 10 | 10 double unders in a row in one set | special | "Unbroken DUs" is the benchmark jumpers talk about [E] | **New**: `longestDuRun` |

**F. Speed** (best 10 s, `bestJpm10s`)

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Quick feet | 120/min | bronze | The classic cardio pace [30] | Have |
| Fast feet | 150/min | silver | | Have |
| Lightning | 180/min | gold | The top of the proficient range, 100–180 [30]. No tier above it (P7) | Have |

**G. Time on the rope** (`jumpTimeS`)

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Full fifteen | 15 min of jumping in one session, the app's own jump goal | single | Gym people think in minutes, and minutes are fair across skills: an alternate step counts as 2 jumps, a double under as 1 [E] | Have |
| First hour | 1 h lifetime | bronze | ≈1.5 weeks at 45 min a week [C] | Have |
| A day on the rope | 24 h lifetime | gold | ≈7 months at 45 min a week [C] | Have |

**H. Consistency** (weekly goal and streak, see 6.1)

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Goal week | The first goal week | single | The loop's first win | Goal |
| Habit made | A 6-week streak | bronze | 6 weeks is the habit threshold in new gym members [3] [S] | Goal |
| Twelve weeks | A 12-week streak | silver | | Goal |
| Half year | A 26-week streak | gold | | Goal |
| Year of rope | A 52-week streak | platinum | | Goal |

**I. Comeback**

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Welcome back | A jump day after 14 or more days without one | single | A return is a fresh start [34]. Celebrate the new start, not the break [5] [S] | Have |

**J. Personal records**

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| New best | The first personal record from the 4th session on (the first sessions set every record) | single | Competence against your own past (P3) | Have |
| Record breaker | 10 personal records | silver | | Have |

A personal record means beating your own best in one of 5 numbers: jumps in a session, longest set, best 10 s speed, double unders in a session, or jumping time in a session. Height and landing force never count (P7).

**K. Skills**

| Badge | Unlock rule | Tier | Why it motivates | Data |
|---|---|---|---|---|
| Explorer | At least 1 set each of basic bounce, alternate step (beta) and double unders or mixed | single | Variety and learning [E] | **New**: `skills` in the summary |
| Switch-up | 3 different skills in one session | single | | **New** |
| First *skill* | The first set of a skill once the band is trained on it: boxer skip, skier, jumping jacks, shuffle, high knees, double bounce, bell, scissors, heel-toe taps, single-leg hops, mummy kicks, twist, cross feet | one per skill | Ties the badges to the Skills tab's "coming soon" cards and to the owner's training videos. Shown locked with a "coming soon" tag until the skill is trained [E] | **New** + detector |

Side swing, criss-cross and the triple under get no badge: one ankle can't see them reliably [30].

**L. Hidden** (shown as "?" until earned)

| Badge | Unlock rule | Data |
|---|---|---|
| Early bird | A session started before 7:00 | Have |
| Night owl | A session started at 21:00 or later | Have |
| Anniversary | A jump day within 3 days of the first session's one-year anniversary | Have |

**M. Seasonal**

| Badge | Unlock rule | Data |
|---|---|---|
| Fresh start 2027 (new id each year) | A jump day from 1 to 7 January. People go to the gym more after a new year, month or week [34] [S]. It comes back every year, so nobody misses it for good | Have |

**Count:** 41 badges, 3 of them existing, plus one "First *skill*" badge for each newly trained skill (13 are waiting). Of these, 34 work in v1 with data the app already has (29 need only session data, and the 5 consistency badges also need the weekly goal setting). Chain 10 and the 2 skill badges need new summary fields. The 3 hidden badges and the seasonal one use existing data but are held back to v2 as a surprise wave.

### 5.3 How to show them

- **Profile card:** "Next up" first (the 3 closest locked badges, with bars), then one tile per family showing the highest tier earned and the next tier's progress. Tapping a tile opens a sheet with every tier and its date [E].
- **Art:** one medal picture per family, about 13, made with `agy`. The tier shows as the medal's ring colour (bronze, silver, gold, platinum) plus a number, which keeps the art small [E].
- **Hidden badges:** shown as a "?" tile with "3 hidden badges", revealed when earned.
- **Retroactive unlocks:** when v1 lands, past sessions unlock badges with their real dates, quietly, followed by one toast: "You'd already earned 9 badges. Have a look on Profile." That avoids a storm of buzzes [E].
- **During a set:** today a badge toasts and buzzes the moment it unlocks, even mid-set (`noteBests` called from the 1 s loop). Hold the toast and the coach line until the set ends, so the jumper isn't distracted [E].

---

## 6. Other mechanics

### 6.1 Verdicts

| Mechanic | Verdict | Why |
|---|---|---|
| **Weekly goal ring** (jump days, Monday to Sunday) | **Build now (v1)** | The core loop (P1, P2). A row of 7 day-dots plus "2 of 3" on Today and Profile. The person chooses 2–5 days, and a change counts from the next week [E]. |
| **Weekly streak with rest passes** | **Build now (v1)** | Emergency reserves and repairs keep people going after a miss [5][6] [S]. Rules [E]: start with 1 pass, earn 1 for every 4 goal weeks, hold at most 2 (Duolingo's limit [7]). A missed week spends one automatically. It keeps the streak alive but doesn't add to it. |
| **Personal records** | **Build now (v1):** coach lines and a "best" mark in History. **v2:** a records list on Profile | Strava highlights your top three [12] [S]. Computed by walking past sessions from oldest to newest, so no new data is needed. |
| **Coach messages tied to progress** | **Build now (v1)** | Positive feedback raises interest [26] [S], and the card already exists (examples in 6.2). |
| **Shareable medal card** | **Later (v2)** | A link to friends without building social features. Reuse `sharecard.js` (1080 × 1350 PNG). |
| **Pause** (sick, injured, away) | **Later (v2)** | Apple allows up to 90 days [9] [S]. Up to 8 weeks here: paused weeks neither add to nor break the streak. An injured jumper should never feel pushed to jump [E]. |
| **Levels / XP** | **Later (v3)**, only as a "rope level" from lifetime jumps. **Avoid** points for each jump. | Nike's levels work because they are passive [24] [S]. Points per jump would reward volume, the thing P7 guards against [E]. |
| **Challenges** | **Later (v3)**: an opt-in monthly challenge with bronze, silver and gold set from the person's own last month | Peloton's tiers [21] and adaptive goals [15] [S]. With one user and no server-run events, personal challenges are the only kind that makes sense [E]. |
| **Social / leaderboards** | **Avoid now.** Later, only friends, only opt-in, and only shared or consistency-based goals ("most jump days", like Local Legend [11]), never "most jumps" | Competition helped in STEP UP [2] [S]. A leaderboard course lowered motivation [16], and a competitive fitness app raised stress while an exploration-based version reduced the downsides [33] [S]. A small user base also makes rankings meaningless [E]. |
| **Reminder notifications** | **Avoid** guilt nudges. Maybe later: a reminder the person schedules, with neutral wording | Users report irritation at app notifications [32] [S]. |
| **Weekly minutes ring** (WHO: 75–150 min of vigorous activity a week [35]) | **Later**, as an option | Jump rope counts as vigorous: the app's METs are 8.8–12.3. A 5-day week of 15-minute jump goals = 75 min, the WHO minimum [C]. Days are simpler to start with [E]. |

### 6.2 Coach lines (examples)

| When | Line |
|---|---|
| Before a session | "This week: 1 of 3 jump days. Today makes 2." |
| Resting between sets | "Longest set today: 84. Unbroken 100 is 16 more in one set." |
| After a record | "New best: 1,240 jumps in a session (was 1,105)." / "Your 2nd-best set ever: 212." |
| Jump goal reached | "15 minutes of jumping: today's goal is done. Cool down whenever you like." |
| Goal met | "3 of 3 days this week. Goal met. Enjoy the rest days." |
| Rest pass used | "Last week used a rest pass. Your 7-week streak is safe." |
| Back after a gap | "Welcome back. Start easy: 5 minutes counts." |
| 6th day in a week | "6 jump days this week. A rest day lets calves and Achilles catch up." |

The coach never says "Don't lose your streak", "You missed yesterday" or "Only 3 days left!" Every number in a line is one the app measured (from the coach spec, `2026-12-21-coach-skills-audit-design.md`).

---

## 7. What to avoid

1. **Rewarding landing force or jump height.** `maxHeightCm` is in every summary, and it's tempting to use. Higher jumps land harder, and good technique stays low [30] [S]. Use landing g only to watch for problems (section 9), never as a badge.
2. **Daily streaks and "every day" badges.** They push beginners to jump daily, which coaches advise against [38] [S], [E].
3. **Unlimited volume.** No session badges above 2,000 jumps or 10 double unders, and nothing like Garmin's "2 activities in one day" [23].
4. **Guilt and loss framing:** "streak at risk", sad mascots, a red "streak lost". People drop off after a highlighted break [5], and they report shame and irritation [32] [S].
5. **Too many easy badges.** No badges for opening the app, connecting the band, signing in or filling in the profile. Novelty fades [27], and most people ignore badges anyway [20] [S]. Each badge should mark something done on the rope [E].
6. **Badges tied to sign-in or to sharing recordings.** Sharing must stay a free choice. The cloud design already notes the trade-off of sharing being on by default, and a reward for it would make that worse [E].
7. **Limited-time badges that can never be earned again** (Apple has those [39] [S]). Seasonal badges return every year [E].
8. **Comparing people with others:** percentiles, "top 10%" and global rankings (P3) [16] [S].
9. **Badges for things the band can't see or isn't sure of:** criss-cross and side swing (arms only), high knees today (not detected yet), and anything that relies on the known false double under [30], README.
10. **Paying to repair a streak.** Rest passes are earned, never bought [E].

---

## 8. Phased rollout

### v1: badges that grow, and a weekly goal (existing data only)

- **Badges:** families A–J (all but Chain 10), "Next up", the detail sheet, retroactive unlocks, and the rule change for Double trouble.
- **Weekly goal ring, streak and rest passes.** Personal records in the coach card and History, plus the coach lines in 6.2.
- **Storage, in plain terms:**
  - *Badges:* the same place as today (`localStorage.badges`, each badge id mapped to its unlock time), with more ids. The server needs no change: it stores any id and keeps the earliest date when merging.
  - *Bests:* `badges.best` also tracks lifetime jumps, lifetime jump time, lifetime double unders, best speed and best session jump time. As today, these are recomputed at start from the session list.
  - *Weekly goal:* one new profile field (`weeklyDays`, 2–5, default 3) with the date it last changed. The profile already syncs as free-form JSON (`map[string]any` on the server). `loadProfile()` must keep the new field instead of dropping it.
  - *Weeks, streak and passes:* computed from session start times, so nothing new is stored. Deleting a session can lower the current streak number, but earned badges keep their dates [E].
- **Art:** about 13 family medals, made with `agy`.

### v2: skills, surprises, sharing

- **Session summary gains** `skills` (jumps, sets and time per skill, which `analyze()` already returns as `a.skills`) and `longestDuRun` (computed from each set's landings). It could also gain `avgImpactG`, for watching health trends only, never shown as a reward.
  - Fill these in for old sessions by re-analysing each session stored on the phone once. Sessions that are only in the cloud get filled in when opened.
  - Session info uploads only once today, so re-upload it after the fill-in.
- **Badges:** Chain 10, Explorer, Switch-up, the hidden badges and Fresh start.
- **Also:** the medal share card, the records list on Profile, and pause (`pausedFrom`/`pausedTo` in the profile).

### v3: grows with the detector

- **Skill badges:** a "First *skill*" badge as each coming-soon skill is trained, and later a 1,000-jump tier per skill.
- **Rope level** on Profile, from lifetime jumps.
- **Monthly personal challenge,** opt-in.
- **"Light feet" coaching** about softer landings, as coach lines only, never a badge or ranking. Accelerometer feedback has helped runners land softer [31] [S]. Build it only after checking landing g against filmed sessions: strap tightness and placement change the reading, and the detector needs landings above 2.5 g, so a very soft landing might not count [E].
- **Social,** only if users ask for it: friends only, opt-in, shared goals.

---

## 9. How to tell if it works

| Watch | How | Good sign |
|---|---|---|
| **Coming back** | Of people who started in a given week, the share with a jump day in week 4 and in week 8 | Higher after v1 than in the 8 weeks before |
| **Jump days per week** | Median per active person | 2–4, not creeping to 6–7 |
| **Goal weeks** | Share of weeks meeting the person's goal | Roughly 50–80%. Much lower means goals are too high, and near 100% means too easy [E] |
| **Return after a break** | Share who jump again within 14 days of a streak ending | Rising |
| **Badge pace** | Days between unlocks per person, after the first week | About one every 1–2 weeks. All in week one means too easy, none for 4 weeks means too hard [E] |
| **Health guardrails** | Weeks with 6 or more jump days. Weeks whose jump time is more than 1.5× the person's previous 4-week average. Median landing g over time (needs `avgImpactG`, v2) | Rare, and flat or falling [E] |

- **Where the numbers come from:** for signed-in people, the server has each session's start time and summary (`jump_sessions`) and badge dates (`profiles`). One SQL query or a small owner-only page is enough. Signed-out people are invisible by design. Report counts, not individuals [E].
- **Few users means signals, not proof.** Judge after 8 weeks or more, because novelty fades over weeks [27] and the effect after a programme is smaller than during it [1] [S].
- **Ask people.** Ask 5 jumpers which badge they are chasing, and whether anything felt like pressure [E].

---

## Sources

Evidence (studies and reviews) unless marked *product* or *repo*.

1. Mazeas A, Duclos M, Pereira B, Chalabaev A. Evaluating the effectiveness of gamification on physical activity: systematic review and meta-analysis of RCTs. *J Med Internet Res* 2022;24(1):e26779. https://www.jmir.org/2022/1/e26779
2. Patel MS, Small DS, Harrison JD, et al. Effectiveness of behaviorally designed gamification interventions with social incentives for increasing physical activity (STEP UP). *JAMA Intern Med* 2019;179(12):1624–1632. https://pubmed.ncbi.nlm.nih.gov/31498375/
3. Kaushal N, Rhodes RE. Exercise habit formation in new gym members: a longitudinal study. *J Behav Med* 2015. https://pubmed.ncbi.nlm.nih.gov/25851609/
4. Lally P, van Jaarsveld CHM, Potts HWW, Wardle J. How are habits formed. *Eur J Soc Psychol* 2010 (UCL summary). https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit
5. Silverman J, Barasch A. On or off track: how (broken) streaks affect consumer decisions. *J Consumer Research* 2023;49(6):1095–1117. https://www.colorado.edu/business/faculty-research/2023/04/19/or-track-how-broken-streaks-affect-consumer-decisions
6. Sharif MA, Shu SB. Emergency reserves: step-goal field experiment (*OBHDP*) and *J Marketing Research* 2017; UCLA Anderson Review summary. https://anderson-review.ucla.edu/emergency-reserves/
7. *Product.* Duolingo: How the streak builds habit. https://blog.duolingo.com/how-duolingo-streak-builds-habit
8. *Product.* Duolingo: Improving the streak. https://blog.duolingo.com/improving-the-streak
9. *Product.* Apple Watch User Guide (watchOS 11): pause rings, goals by day of the week. https://support.apple.com/en-md/guide/watch/apd29b30023c/11/watchos
10. *Product.* Strava: Streaks. https://support.strava.com/en-us/articles/15401580-streaks-on-strava
11. *Product.* Strava: Local Legends. https://support.strava.com/hc/en-us/articles/360043099552-Local-Legends
12. *Product.* Strava: Best Efforts. https://support.strava.com/en-us/articles/15401646-what-are-best-efforts-on-strava
13. Ryan RM, Deci EL. Self-determination theory and the facilitation of intrinsic motivation, social development, and well-being. *Am Psychol* 2000;55(1):68–78. https://pubmed.ncbi.nlm.nih.gov/11392867/
14. Teixeira PJ, Carraça EV, Markland D, Silva MN, Ryan RM. Exercise, physical activity, and self-determination theory: a systematic review. *IJBNPA* 2012;9:78. https://pmc.ncbi.nlm.nih.gov/articles/PMC3441783/
15. Adams MA, et al. Adaptive goal setting and financial incentives: a 2 × 2 factorial RCT to increase adults' physical activity. *BMC Public Health* 2017;17:286. https://pmc.ncbi.nlm.nih.gov/articles/PMC5372290/
16. Hanus MD, Fox J. Assessing the effects of gamification in the classroom: a longitudinal study. *Computers & Education* 2015;80:152–161. https://doi.org/10.1016/j.compedu.2014.08.019
17. Kivetz R, Urminsky O, Zheng Y. The goal-gradient hypothesis resurrected. *J Marketing Research* 2006;43:39–58. https://business.columbia.edu/faculty/research/goal-gradient-hypothesis-resurrected-purchase-acceleration-illusionary-goal
18. Grant S, Betts B. Encouraging user behaviour with achievements: an empirical study. *MSR* 2013. https://research.cs.queensu.ca/home/scott/papers/MSR2013.pdf
19. Anderson A, Huttenlocher D, Kleinberg J, Leskovec J. Steering user behavior with badges. *WWW* 2013. https://archives.iw3c2.org/www2013/proceedings/p95.pdf
20. The Phantom Steering Effect in Q&A websites (arXiv, 2020). https://arxiv.org/abs/2002.06160
21. *Product.* Peloton: Challenges. https://www.onepeloton.com/en-GB/blog/peloton-challenges
22. *Product.* Peloton: Milestones. https://www.onepeloton.com/en-GB/blog/milestones
23. *Product.* Garmin: New badges to earn in Garmin Connect. https://garmin.com/en-GB/blog/get-more-out-of-garmin-connect-with-new-badges-to-earn
24. *Product.* Nike: Run Levels in the NRC app. https://www.nike.com/help/a/nrc-run-level
25. Lepper MR, Greene D, Nisbett RE. Undermining children's intrinsic interest with extrinsic reward. *J Pers Soc Psychol* 1973;28(1):129–137. https://doi.org/10.1037/h0035519
26. Deci EL, Koestner R, Ryan RM. A meta-analytic review of experiments examining the effects of extrinsic rewards on intrinsic motivation. *Psychol Bull* 1999;125(6):627–668. https://pubmed.ncbi.nlm.nih.gov/10589297/
27. Koivisto J, Hamari J. Demographic differences in perceived benefits from gamification. *Computers in Human Behavior* 2014. https://gamification-research.org/2014/03/demographics/
28. Hamari J. Do badges increase user activity? A field experiment on the effects of gamification. *Computers in Human Behavior* 2017;71:469–478. https://webpages.tuni.fi/gamification/2018/09/20/badges-increase-user-activity-a-field-experiment-on-the-effects-of-gamification/
29. *Product.* Fitbit lifetime badges (MyHealthyApple list). https://www.myhealthyapple.com/want-or-earned-a-lifetime-badge-on-fitbit-learn-all-about-fitbits-lifetime-badges
30. *Repo.* `docs/jump-rope-skills.md`: landing loads (§2, "Loads and impacts"), technique and speed ranges (§1–2), what one ankle can and can't see (§0, §6). Its own tags apply.
31. Crowell HP, Davis IS. Gait retraining to reduce lower extremity loading in runners. *Clin Biomech* 2011. https://pmc.ncbi.nlm.nih.gov/articles/PMC3014399/
32. UCL and Loughborough, *British Journal of Health Psychology* 2025: emotional strain of fitness and calorie-counting apps (58,881 posts). https://www.ucl.ac.uk/news/2025/oct/emotional-strain-fitness-and-calorie-counting-apps-revealed
33. Bai Z, Xu C, Ailikamujiang E, Sun Y. The dark side of gamification: an experimental study on digital fitness apps. *Kybernetes* 2025;54(15). https://eprints.lancs.ac.uk/id/eprint/236648/ (read from the abstract only)
34. Dai H, Milkman KL, Riis J. The fresh start effect: temporal landmarks motivate aspirational behavior. *Management Science* 2014;60(10):2563–2582. https://faculty.wharton.upenn.edu/wp-content/uploads/2014/06/Dai_Fresh_Start_2014_Mgmt_Sci.pdf
35. Bull FC, et al. WHO 2020 guidelines on physical activity and sedentary behaviour. *Br J Sports Med* 2020. https://pmc.ncbi.nlm.nih.gov/articles/PMC7719906/
36. *Product.* Crossrope app (App Store listing). https://apps.apple.com/us/app/jump-rope-training-crossrope/id996680141
37. *Product.* Tangram SmartRope app (App Store listing). https://apps.apple.com/my/app/smartrope/id1434035222
38. *Product.* Crossrope: How to avoid injury when jumping rope (vendor advice). https://www.crossrope.com/blog/how-to-avoid-injury-when-jumping-rope/
39. *Product.* Macworld: Apple Watch Activity challenge badges (limited editions). https://www.macworld.com/article/231140/how-to-get-all-of-the-apple-watch-activity-challenges-badges.html
40. *Product.* Duolingo: Leagues and leaderboards. https://blog.duolingo.com/duolingo-leagues-leaderboards/
41. *Product.* Apple Community: the "Perfect Week (Move)" award (Monday to Sunday). https://discussions.apple.com/thread/254186614
