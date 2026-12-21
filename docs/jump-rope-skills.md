# Jump rope skills, biomechanics and single-ankle IMU detection

Research notes for the jump rope tracker: one M5Stack AtomS3R (BMI270, accelerometer ±16 g, gyroscope ±2000 dps, 200 Hz) strapped to **one ankle**, used by a fitness jumper in ~30 min gym sessions that mix rope skills with walking and resting.

Compiled 2026-12-19. Every number carries a tag:

- **[S]** stated in the cited source.
- **[C]** computed by us from numbers in the cited source (the calculation is shown).
- **[E]** our estimate or engineering judgement. No source; verify it against the labelled recordings.

Sources are numbered `[n]` and listed at the end with URLs.

---

## 0. Key takeaways

1. **Names vary a lot.** "Skip jump" and "shuffle" mean different moves to different coaches (see 1.2). Confirm on video what *this* jumper means before building classes on the names.
2. **The ankle sees feet, not arms or rope.** Criss-cross and side swing differ from a basic bounce only in the arms, so one ankle cannot tell them apart. A double under looks like a high single bounce unless you also know the rope speed.
3. **The best jump signature is flight then landing.** A short near-0 g window (whole body airborne) followed by an impact spike. Walking never has a near-0 g window at the ankle. Rope jumping does, on every jump for two-foot skills and between steps for alternating skills.
4. **Count rope turns differently per foot pattern.** In two-foot skills the sensor foot lands on every rope turn. In alternating skills (alternate step, high knees) it lands only on every **second** turn. In double unders the rope turns twice per landing.
5. **Useful numbers:**

| Quantity | Value |
|---|---|
| Flight time, basic bounce | ~0.10–0.25 s **[C]** |
| Flight time, fast alternate step | 0.07–0.09 s **[S]** |
| Flight time, double under | ~0.28–0.33 s **[C]** |
| Tibial landing peak, two-foot rope jumping | 4.5 g (experienced) to 8.7 g (novice) **[S]** |
| Running tibial peaks, for comparison | 2–12 g **[S]** |
| Rope speed, proficient jumpers | 100–180 turns/min **[S]** |
| Walking step frequency | 1.4–2.3 Hz **[S]** |

---

## 1. Skill catalogue (beginner to intermediate, fitness context)

### 1.1 Catalogue

| # | Skill (canonical name) | Common other names | Definition (source) | Level |
|---|---|---|---|---|
| 1 | **Basic bounce** | bounce step, basic jump, two-foot hop, two-feet bounce, single bounce, "feet together" | Jump off both feet together and land lightly on the balls of the feet, once per rope turn. Stay no more than ¾ in (1.9 cm) off the floor [4]. "Jump only 1–2 inches off the ground" [6]. | Beginner [6][7] |
| 2 | **Double bounce** (beginner style) | rebound bounce | Two small hops per rope turn: the jump over the rope plus a small rebound while the rope is overhead. IJRU names it as a basic jump that is not scored [3]. The definition is common usage **[E]**. | Beginner |
| 3 | **Alternate foot step** | alternating foot, jogging step, running in place, speed step (competition) | "Alternate feet, as if jogging in place" [4][6]. The non-jumping foot lifts a little more than 1 in (2.5 cm) [4]. IJRU speed events require it: "only the right foot must touch the ground and on the next jump only the left foot" [1]. | Beginner [6][7] |
| 4 | **Boxer skip** | boxer step, boxer shuffle | Shift your weight from one foot to the other instead of bounding [11]. The unloaded foot "lazily taps" the ground [8]. Switch every skip or every few skips. One example shows three hops on one leg before switching [8][10]. Another version alternates the landing foot on every rope pass, side to side [14]. Crossrope: shifting weight side to side lets you jump longer [7]. | Beginner–intermediate |
| 5 | **Side straddle** | jumping jacks, jump rope jacks, straddle | "Feet jump together then feet jump apart (one foot at 9 o'clock and one at 3 o'clock)" [6]. "Like a jumping jack" [12]. Crossrope calls it "jump rope jacks" [7]. | Beginner [6] |
| 6 | **Skier** | side-to-side, lateral hop | "Feet are together, jump side to side (3 o'clock and 9 o'clock)" [6]. Jump over an imaginary line [12]. | Beginner [6] |
| 7 | **Bell** | front-to-back, forward–backward | "Feet are together, jump forward and then jump backward" [6][12]. | Beginner [6] |
| 8 | **Scissors** | forward straddle, front–back split | "One foot at 12 o'clock and one foot at 6 o'clock. Switch feet with each jump" [6]. Both feet land together, split front and back [12]. | Beginner–intermediate [6] |
| 9 | **High knees** | high knee step, high step | "Jump on left foot and raise right knee, then switch" [6]. A higher-intensity version of the alternate foot step [7]. | Beginner–intermediate [6][7] |
| 10 | **Heel taps / toe taps** | heel-to-toe, heel toe step, heel toes, toe-to-toe | Bounce on one foot while the other foot taps its heel in front. Alternate on every bounce [13]. Heel-to-toe: the right heel taps in front, then the right toe taps behind, then the left [6]. Crossrope lists a "heel toe step" [7]. | Beginner–intermediate [6] |
| 11 | **Single-leg hop** | one-foot hop, single foot jumps | Jump on one foot with the other foot bent behind the body [6]. Hard on the calves [7]. | Beginner [6] |
| 12 | **Skip step** | skip knees, kick-step, double-tap boxer | Two hops on one foot, then two on the other. In the kick-step the free foot kicks forward on the second hop [12]. In skip knees the free knee lifts [13]. "Double tap" is the boxer skip with 2 hops per foot [8]. | Beginner–intermediate |
| 13 | **Forward shuffle** | shuffle, running-man-style shuffle | Alternating hops. The free knee lifts "like you're doing a skip" and the foot is pushed forward while the weight stays back. The hips twist [9]. JMU defines it differently: "jump while shuffling feet and moving forward" [6]. | Intermediate |
| 14 | **Criss-cross** | cross, crossover, cross-over | The arms cross in front of the body. The feet do a basic bounce [6][12]. IJRU difficulty level 0.5 [3]. | Beginner–intermediate [6] |
| 15 | **Side swing** | side swing to jump | The rope swings beside the body and does not pass under the feet. Often followed by a jump ("side swing to jump") [6][13]. Crossrope calls it active rest [7]. IJRU does not score a basic side swing [3]. | Beginner [6] |
| 16 | **Double under** | DU, power jump | The rope passes under the feet twice per jump [6]. IJRU: "both feet land simultaneously after the rope has passed under the feet twice" [1]. Level 1 [3]. | Intermediate [6] |
| 17 | Triple under (for reference) | TU | Three rope passes per jump, both feet land together [1]. Level 2 [3]. | Advanced |

### 1.2 Ambiguous names and same-move groups

- **"Skipping"** is the general word for jump rope in many English-speaking countries. The research literature says "rope skipping" [16][21]. So "skip jump" may just mean "a jump".
- As a named skill, **"skip jump" usually means one of two things.** It is either the *skip step* (two hops per foot, like the childhood skipping gait: FightCamp's "skip knees" [13], ExpertBoxing's "kick-step" [12]) or the *boxer skip* (weight shift [8]). **Ask the jumper or check the first video.** One ankle sees these two differently. The skip step gives a landing sequence of 2 heavy, 2 light. The boxer skip switching every turn gives heavy, light alternating.
- **"Shuffle"** has three meanings:
  - (a) the *boxer shuffle*, which is the boxer skip [14];
  - (b) the Jump Rope Dudes *forward shuffle*: alternating hops with one foot pushed forward [9];
  - (c) JMU's *forward shuffle*, which travels forward [6].
- **These names are the same move:**
  - basic bounce = bounce step = basic jump = two-foot hop = feet together
  - alternate foot step = jogging step = running in place = speed step
  - boxer skip = boxer step = boxer shuffle
  - side straddle = jumping jacks
  - scissors = forward straddle
  - criss-cross = cross = crossover
- **Easily confused but different:**
  - the *double bounce* (2 hops per rope turn, slow rope) and the *double under* (2 rope turns per hop);
  - *scissors* (both feet land, split) and *heel taps* (one foot carries the weight, the other taps).

---

## 2. Per-skill mechanics: foot pattern, turns per landing, speed, flight, ankle motion

"Turns per landing of one foot" means how many rope turns pass for each landing of the instrumented foot. This sets how a per-foot landing count turns into a jump count.

| Skill | Foot pattern | Rope turns per landing of ONE foot | Typical rope speed, average adult (turns/min) | Flight time / height | Main ankle motion |
|---|---|---|---|---|---|
| Basic bounce | Both feet together | 1 | 100–180, proficient range [20] **[S]**. 120 is the classic cardio pace, 200+ for trained jumpers [5] **[S]**. 150–180 for "aggressive" intervals [15] **[S]**. Recreational fitness pace probably 110–150 **[E]**. | At ½–¾ in of foot clearance [5]: flight ≈ 0.10–0.12 s **[C]** (t = √(8h/g)). Elites at 100/140/180 rpm (style not stated): contact 61.5/51.0/48.3 % of the cycle [20], so flight ≈ 0.23/0.21/0.17 s **[C]**. Two-foot jumping at 132/min (metronome): contact 0.22 s, flight 0.255–0.285 s [19] **[S]**. | Vertical. Small ankle plantar/dorsiflexion. Shank pitch small **[E]**. |
| Double bounce | Both feet | 1 rope turn per 2 hops | Slow, ~60–100 **[E]** | Two short hops per turn **[E]** | Vertical, small |
| Alternate foot step | Alternating, one foot per turn | 2 | Fitness: ~140 steps/min (participants needed >140/min, mean 140.6) [18] **[S]**. Trained speed step: 222 (novice) to 260 (advanced) steps/min [16] **[S]**. World record: 232 steps in 30 s ≈ 7.7 steps/s ≈ 464/min [21] **[S]**/**[C]**. | Air time 0.07–0.09 s at 222–260 steps/min [16] **[S]**. ≈0.18 s at 140/min if there is no double support (0.43 s step − 0.25 s contact [18]) **[C]**. | Vertical, plus a small sagittal knee lift (free foot ~1 in up [4]) |
| Boxer skip | Weight shifts. One foot loaded, the other taps | Loaded landing every 2 turns (switching every turn), or every 2N turns (switching every N) [8] | Similar to bounce. An endurance pattern [7], ~110–160 **[E]** | Low, like a bounce **[E]** | Vertical plus a small lateral weight shift (roll) **[E]** |
| Side straddle | Both feet, apart then together | 1 | ~100–150 **[E]** | Like a bounce, slightly higher **[E]** | Lateral (abduction/adduction), alternating every turn |
| Skier | Both feet together, side to side | 1 | ~100–150 **[E]** | Like a bounce **[E]** | Lateral translation, alternating every turn |
| Bell | Both feet together, front to back | 1 | ~100–150 **[E]** | Like a bounce **[E]** | Forward/back translation, alternating every turn |
| Scissors | Both feet, split front and back, switching | 1 | ~100–150 **[E]** | Like a bounce **[E]** | Forward/back, plus shank/foot pitch change (front foot flat, rear heel up) **[E]** |
| High knees | Alternating with a big knee lift | 2 | ~110–170 **[E]** | Whole-body flight short. The lifted ankle rises ~20–40 cm **[E]** | Large sagittal rotation (knee lift). Shank pitch swing ~60–90° **[E]** |
| Heel / toe taps | One foot hops, the other taps, alternating | 2 for the hop landing. The tap touches on the other turn | ~100–150 **[E]** | Short **[E]** | Sagittal: foot reaches forward (heel) or back (toe) **[E]** |
| Single-leg hop | One foot only | 1 (hopping foot). None (raised foot) | Slower, ~90–130 **[E]**. Hopping on one leg at 132/min tested in [19] | Hopping on one leg at 132/min: contact 0.26–0.28 s, flight 0.21–0.25 s [19] **[S]** | Vertical, larger per-foot load |
| Skip step (2 hops per foot) | L, L, R, R | 2 per foot, in pairs (2 landings, then 2 turns off) | ~110–150 **[E]** | Short **[E]** | Vertical, plus knee lift or kick on the free leg |
| Forward shuffle | Alternating hops, free foot pushed forward | 2 | ~110–150 **[E]** | Short **[E]** | Sagittal kick-forward, hip twist (yaw) [9] |
| Criss-cross | Feet as in basic bounce | 1 | Like the bounce, often slower **[E]** | Like the bounce | Same as the bounce (only the arms differ) |
| Side swing | No jump over the rope. Feet stay down or do a rhythm bounce [13] | ∞ (no rope passes under) | Same rope tempo **[E]** | Usually no flight **[E]** | Little or none |
| Double under | Both feet together | 1 landing per 2 rope turns | 214–240 turns/min ≈ 107–120 jumps/min. From total cycle 0.50–0.56 s (skilled and unskilled high-school jumpers) [22] **[C]**. | Contact 0.20–0.24 s, flight 0.28–0.33 s (sum of phases P1+P2 and P3+P4 in [22]) **[C]**. Toe height 16–26 cm [22] **[S]**. Flight ≈ 9.6–13.4 cm of centre-of-mass rise **[C]**. | Vertical, higher. Some people tuck or pike, which adds shank pitch in flight **[E]** |

**Flight time to jump height** uses h = g·t²/8, the same formula as the skating IMU study [30]: 0.07 s → 0.6 cm, 0.10 s → 1.2 cm, 0.17 s → 3.5 cm, 0.21 s → 5.4 cm, 0.25 s → 7.7 cm, 0.28 s → 9.6 cm, 0.33 s → 13.4 cm **[C]**.

**Loads and impacts from the literature:**

| Measure | Finding |
|---|---|
| Peak vertical ground reaction force (GRF), speed (alternate) step | About 3× body weight (BW), back to zero within ~200 ms [16] **[S]** |
| Peak GRF, alternate step at ~140/min | 2.8 BW barefoot, 2.9 BW shod. Centre-of-mass displacement 8.7–9.7 cm. Contact 239–263 ms [18] **[S]** |
| Bounce vs alternate step (adolescents) | Peak force 20.24 vs 24.91 and loading rate 366 vs 511 "BW/s", reported in BW. The magnitudes suggest N/kg, i.e. ≈2.1 vs 2.5 BW **[E]**. The point: alternate steps load each foot more than two-foot bounces [17] **[S]** |
| Double under peak GRF | ≈49–50, units not stated. Consistent with N/kg, ≈5 BW **[E]** [22] |
| Tibial acceleration, two-foot rope jumping | Peak 4.52 g (experienced) vs 8.73 g (novice). Shin-mounted accelerometer at 1000 Hz. Rope mass made no significant difference [23] **[S]** |
| Elite speed step (world-record case) | Contact 92–110 ms. Left–right differences in contact, impulse and toe clearance (left 3.7 cm vs right 4.7 cm average) [21] **[S]** |
| Tempo vs joint motion (elites) | From 100 to 180 rpm, range of motion falls: knee 49° → 9°, ankle 53° → 21°. The authors call 92–100 rpm "optimal … from an injury prevention standpoint" [20] **[S]** |

**Competition context (upper bounds, not targets):**

- IJRU speed events: Single Rope Speed Sprint (30 s) and Speed Endurance (180 s) [2].
- Speed is judged by counting the right foot in an alternating step [1].
- Double unders and triple unders are counted only when both feet land together [1].
- The 30 s record is 232 [21].

---

## 3. What one ankle IMU should see, and how to separate the skills

### 3.1 Physics of the signal

**Assumed mount:** lateral shank just above the malleolus, strapped tight. The running literature suggests a malleolus-level mount to limit rotational artefacts [24].

**Axes:** align gravity during quiet standing **[E]**.

- **V**: vertical.
- **AP**: forward/back. The walking direction during walking bouts gives this axis.
- **ML**: side to side.
- **Gyroscope pitch**: rotation about ML (sagittal shank swing, knee lift).
- **Gyroscope roll**: rotation about AP (leg abduction).
- **Gyroscope yaw**: rotation about the long axis of the shank (twists).

The signal has four phases:

- **Flight.** When the whole body is ballistic, the accelerometer reads close to **0 g** whatever its orientation. Muscle-driven limb motion adds some reading on top: shank rotation adds centripetal and tangential terms **[E]**. Skating IMU work detects flight from this kind of drop (a 1.5 g "gravitational threshold" crossing) and from take-off and landing peaks [30] **[S]**.
- **Landing.** A sharp spike, mostly along the shank. At the tibia: 4.5–8.7 g in rope jumping [23], 2–12 g in running [24] **[S]**. A sensor at the malleolus or on the shoe may read higher than mid-tibia. A loose strap adds ringing **[E]**.
- **Contact (stance).** About 1 g plus a deceleration and push-off bump lasting roughly 0.1–0.37 s, depending on tempo and skill [16][18][19][20] **[S/C]**.
- **Walking.** No near-0 g window at the ankle. The foot is either on the ground or being swung by the leg muscles. Heel strikes come once per stride, at half of the 1.4–2.3 Hz step frequency, i.e. ~0.7–1.15 Hz per foot [33] **[S]/[C]**. A frequency-only walking detector systematically mistakes rope jumping for walking [33] **[S]**, so cadence alone is not enough.

**Sampling.** At least 200 Hz is recommended for peak tibial acceleration, and 96.3 % of impact signal energy is below 50 Hz [24] **[S]**. 200 Hz is enough for counting and flight timing: ±5 ms resolution means ±1 mm of height error at 0.1 s flight **[C]**.

**Range.** Keep the accelerometer at ±16 g. The DaLiAc dataset used ±6 g at the ankle [27]. Rope-jump tibial peaks reach ~9 g in novices [23], so ±6 g or ±8 g can clip **[E]**.

### 3.2 Expected signature per skill

| Skill | Near-0 g flight at sensor | Impact at sensor | Impact cadence at sensor | L/R pattern seen | Dominant gyro | Horizontal accel | Key separating cue |
|---|---|---|---|---|---|---|---|
| Basic bounce | Every turn, ~0.1–0.25 s | Every turn, moderate | = rope rate (1.7–3 Hz) | Symmetric (sensor foot lands every time) | Small pitch | Small | Baseline class |
| Alternate step | Short dips (0.07–0.18 s) **twice** per sensor-foot cycle | **Strong every 2nd turn.** Weak transmitted bump from the other foot in between **[E]** | = rope rate ÷ 2 (≈1.2–2.2 Hz) **[C]** | Strong/weak alternation | Moderate pitch at half the rope rate | Small | Strong/weak alternation. Short flights |
| Boxer skip | Short or none on the tapping foot **[E]** | Alternating loaded/tap, or runs of N loaded then N taps | Every turn (taps included) | Runs of 1, 2 or 3 [8] | Small pitch, some roll (weight shift) **[E]** | Small ML sway **[E]** | Run length of the amplitude sequence. Tap contacts rather than full flight |
| Skip step (2 per foot) | Like the alternate step **[E]** | Two strong, then two weak/none | Pairs | L, L, R, R | Pitch burst on the free-leg pair **[E]** | Small | Pairs in the landing sequence |
| Side straddle | Every turn | Every turn | Rope rate | Symmetric | **Roll** alternating every turn (abduction) **[E]** | ML alternating sign every turn | Roll angle changes between landings |
| Skier | Every turn | Every turn | Rope rate | Symmetric | Little roll (legs stay parallel) **[E]** | **ML** alternating sign every turn | ML bursts *without* a roll-angle change |
| Bell | Every turn | Every turn | Rope rate | Symmetric | Little pitch change **[E]** | **AP** alternating every turn | AP bursts without a pitch-angle change |
| Scissors | Every turn | Every turn (both feet land) | Rope rate | Symmetric | **Pitch angle alternates** every turn (front foot flat vs rear heel up) **[E]** | AP alternating | AP plus alternating pitch, impacts every turn |
| High knees | Short whole-body flight. The sensor leg is airborne ~1.5 cycles when it is the lifted leg | Strong every 2nd turn | Rope rate ÷ 2 | Strong/none | **Large pitch** (hundreds of °/s **[E]**) | AP from the shank swing | Pitch amplitude far above the alternate step |
| Forward shuffle | Short | Every 2nd turn | Rope rate ÷ 2 | Alternating | Pitch plus some yaw (hip twist [9]) | AP kick forward | Between alternate step and high knees |
| Heel / toe taps | Short | Strong hop on one turn, light tap on the next | Rope rate | Strong/light | Pitch alternating (foot forward / back) | AP | Looks like scissors but impacts are unequal |
| Single-leg hop (on sensor leg) | Every turn | Every turn, larger per-foot load, longer contact (0.26–0.28 s vs 0.22 s two-foot [19]) | Rope rate | Always on sensor leg | Small | Small | Longer contact, higher peak than a bounce |
| Single-leg hop (other leg) | Sensor leg hangs: small oscillation, no impacts **[E]** | None | – | – | Small, rhythmic | Small rhythmic | Looks like rest with rhythmic vibration. Hard |
| Criss-cross | As basic bounce | As basic bounce | As basic bounce | As basic bounce | As basic bounce | As basic bounce | **Not separable at the ankle** |
| Side swing | Usually none **[E]** | Small rhythm bounce or none | Rope rate or none | – | Small | Small | Rhythmic but no free-fall. **Do not count as a jump** |
| Double under | **Long, ~0.28–0.33 s** | Larger | ≈1.8–2.0 Hz jumps [22] **[C]** | Symmetric | Possible pitch in flight (tuck) **[E]** | Small | Flight > ~0.25 s at ~2 Hz |
| Walking (not jumping) | **None** | Heel strike 1–3 g **[E]** | 0.7–1.15 Hz per foot [33] **[C]** | Strike / swing | **Large pitch swing** every stride **[E]** | AP | No near-0 g. Large pitch swing |
| Rest / standing | None | None | – | – | ~0 | ~0 | Low variance, ~1 g |

### 3.3 Pairs that are hard from one ankle, and what would help

| Hard pair | Why | What would help |
|---|---|---|
| **Criss-cross vs basic bounce** (also crosses inside double unders) | The difference is only in the arms [6][12]. | A wrist IMU: crossing shows large wrist roll and adduction **[E]**. Or a rope-handle sensor. Or label from video and accept "bounce" in the app. |
| **Side swing (with a rhythm bounce) vs basic bounce** | If the jumper keeps bouncing with real flight, the feet do the same thing [13]. | A wrist or handle sensor. In practice, side swings with no flight will not be counted, which is the right outcome. |
| **Double under vs high single bounce ("power jump")** | The ankle sees jump height and cadence, not how many rope turns pass. | A rope-rate signal: a wrist IMU, a handle sensor, or the phone microphone hearing rope strikes. Acoustic jump counting on phones reached 0.32 error per 30 s [29]. Otherwise use flight > ~0.25 s plus a ~2 Hz cadence and accept some confusion **[E]**. |
| **Skier vs side straddle** | Both move the sensor ankle sideways, alternating every turn. | Roll-angle change (straddle abducts the leg) **[E]**. A second ankle sensor makes it trivial: the ankles move in the same direction in skier and opposite directions in straddle. |
| **Bell vs scissors vs heel taps** | All move the sensor ankle forward and back every turn. | Pitch-angle alternation (scissors, heel taps) and impact equality (scissors equal, taps unequal) **[E]**. A second ankle sensor helps most. |
| **Alternate step vs boxer skip vs forward shuffle vs skip step** | All are "one foot at a time" patterns. | The sequence of impact amplitudes (strong/weak run lengths), pitch amplitude, and whether the off-foot taps. Needs labelled data. |
| **Single-leg hop on the *other* leg vs rest** | The sensor leg is in the air. | Rhythmic low-level vibration at the rope rate. Mostly accept it as "unknown". |
| **Which foot is which** | You only see one side. Left/right asymmetry is real even in elites [21]. | Always wear the sensor on the **same ankle** and record which. Per-foot metrics are only valid for that side. |

---

## 4. Published work on IMU jump detection, rope skipping and skill classification

There are **few peer-reviewed papers that classify rope-skipping *skills* with wearables**. We found none that separates footwork skills from an ankle IMU. The closest evidence:

- activity-recognition datasets that include rope jumping as one class;
- jump-counting and jump-type classification in other sports;
- rope-skipping biomechanics papers with force plates or motion capture.

| Study | Sensor / location | Rate, range | Task | Method / features | Reported result |
|---|---|---|---|---|---|
| Reiss & Stricker 2012, **PAMAP2** dataset [25] | 3 IMUs: dominant wrist, chest, **dominant ankle** | 100 Hz. Two accelerometers, ±16 g and ±6 g | 18 activities incl. **rope jumping**, 9 subjects | Benchmark dataset | Public data: a real ankle-IMU rope-jumping class to compare against |
| Arif & Kattan 2015, PLoS ONE [26] | PAMAP2 wrist / chest / ankle | 100 Hz | 12 activities incl. rope jumping | 5 s windows, 12 time-domain features per axis, rotation forest | Overall 98 % (all sensors). Rope jumping, **ankle sensor alone**: precision 1.000, recall 0.937, F 0.967 |
| Leutheuser et al. 2013, PLoS ONE (**DaLiAc**) [27] | SHIMMER on hip, chest, wrist, **left ankle** | 204.8 Hz. Accelerometer ±6 g. Ankle gyroscope ±2000 °/s | 13 activities incl. rope jumping, 19 subjects | 5 s windows, 50 % overlap, 152 features, hierarchical SVM/AdaBoost/kNN | Overall 89.6 %. **Rope jumping 100 %** (236/236 windows). "The gyroscope improves the classification of … rope jumping." |
| Soro et al. 2019, Sensors [28] | Smartwatches on **wrist and ankle** | ~100 Hz | 10 CrossFit exercises (incl. box jump, burpee). No rope | CNN, 4 s windows | Recognition 99.96 %. Count within ±1 rep in 91 % of sets |
| Hou & Liu 2022, Sensors [29] | Phone or headphone **microphone** | Audio | Rope jumping count, speed, intensity | Short-time energy, dual-threshold endpoint detection | Count error 0.32 per 30 s. Their comparison: Smart Rope handle sensor 1.8, YaoYao Apple Watch app 2.6, vision app 6.3 per 30 s |
| MacDonald et al. 2017, Phys Ther Sport (VERT) [32] | Waist / iliac crest IMU | – | Volleyball jump count and height | Commercial device | Practice: sensitivity 96.8 %, specificity 100 %. Over-counts in matches. Height bias ~2.5 cm low |
| Bruening et al. 2018, PLoS ONE [30] | Lower-back IMU | 128 Hz, 10 Hz low-pass | Figure-skating jumps | Take-off and landing peaks > 25 m/s², 0.3–0.85 s apart, plus a rotation peak > 688 °/s. Flight-time methods compared | 39/41 jumps detected. Best flight-time error 0.03 s, height 3.3 cm. h = g·t²/8 |
| Jauhiainen & Jones 2022, CEUR (MobileHCI workshop) [31] | Waist + **both ankles** (lateral, just above the shoe) | 120 Hz, video-synced | 8 volleyball jump types, 11 athletes | Threshold jump detection, then binned windows into a random forest. Leave-one-athlete-out | F1 **0.967**. **Both ankles beat the waist.** The authors explain: "the waist moves in similar ways across the jumps, while the feet do something different every time" |
| Straczkiewicz et al. (arXiv 2207.07443) [33] | Wrist, hip, phone etc. | 10 Hz resampled | Walking recognition across 20 public datasets (1240 subjects) | Step frequency 1.4–2.3 Hz, amplitude ≥ 0.3 g | "Specificity was systematically low for jumping". Over-estimates walking during rope jumping |
| Felix et al. 2015, IJES proc. [23] | Tibia (antero-medial) accelerometer | 1000 Hz | Two-foot rope jumping, 3 rope types | Peak long-axis acceleration | **4.52 g experienced vs 8.73 g novice**. Novices more variable |
| van Middelaar et al. 2023, MSSE [24] | Tibial IMUs | 240 Hz, ±16 g, ±2000 °/s | Running | 3D peak tibial acceleration | Peaks typically **~2–12 g**. ≥200 Hz needed. 96.3 % of energy < 50 Hz |
| Kim et al. 2017, KJSB [22] | Motion capture + force plate | 200 / 1000 Hz | **Double unders**, skilled vs unskilled | Phase analysis | Cycle 0.50–0.56 s. Skilled jumpers have shorter flight and less centre-of-mass rise |
| Gowitzke & Brown 1989, ISBS [16] | Force plate + 200 fps film | – | Speed skipping, novice vs advanced | – | 222 vs 260 steps/min. Contact 0.19 vs 0.16 s. Air 0.09 vs 0.07 s. ~3 BW |

Notes:

- IJRU now allows **AI judges** for speed counting if they meet a certified confidence score [34]. Automated rope counting is accepted at competition level, although it is video-based there.
- The commercial Smart Rope and YaoYao comparison above comes from [29]. Those are product claims, not independent validations.
- The VERT numbers come from the volleyball IMU systematic review's tables (Sensors 2023) [32]. The original paper is paywalled.

**Transferable methods:**

1. Detect jump candidates with a physics rule: a flight window bracketed by take-off and landing peaks, with a plausible interval. Classify afterwards. Every jump study above does this [30][31].
2. Use windows longer than one jump (~2–5 s) for the skill classifier, so that patterns lasting two turns are visible: alternation, run lengths, lateral sign flips [26][27][31] **[E]**.
3. The gyroscope matters for ankle-based activity classes [27].
4. Validate leave-one-session-out (or leave-one-subject-out) so the model is not tuned to one recording [31].

---

## 5. Recommendations for this app

### 5.1 Taxonomy, phased

**Phase 0: activity state (do first, needed for the "time jumping vs walking" chart)**

| Class | Rule of thumb **[E]** |
|---|---|
| Rest / standing | Acceleration magnitude ~1 g ± 0.1 g. Low gyro |
| Walking | Ankle strikes at 0.7–1.15 Hz per foot. Large pitch swing. **No** near-0 g windows |
| Jumping | ≥3–4 consecutive "flight → landing" events with landing-to-landing intervals of 0.2–0.8 s |
| Other / transition | Anything else (picking up the rope, adjusting) |

**Phase 1: skill classes that one ankle can plausibly separate**

| App class | Merges | Jump-count rule (rope turns) |
|---|---|---|
| **Bounce** (two-foot single under) | basic bounce, criss-cross, side-swing-then-jump, small bell/skier | 1 per sensor-foot landing |
| **Alternating step** | alternate foot step / jogging, boxer skip (alternating every turn), forward shuffle | 2 per strong sensor-foot landing. Or count weak transmitted landings too, and check the pattern stays consistent |
| **High knees** | high knees (big-pitch alternating) | 2 per sensor-foot landing |
| **Double under** | double unders (and triples if they ever appear) | 1 DU jump = 2 rope turns per landing |
| **Lateral** | skier, side straddle | 1 per landing |
| **Front–back** | bell, scissors, heel/toe taps | 1 per landing (taps: count the hop landings and the taps together as rope turns) |
| **Unknown jumping** | anything that is jumping but not confidently one of the above | Count landings, flag the class as unknown |

**Phase 2 (after labelled data):** try splitting Lateral into skier vs straddle, Front–back into bell vs scissors vs taps, and boxer skip / skip step out of Alternating. Do these only if leave-one-session-out accuracy is good.

**Do not attempt from one ankle:** criss-cross, side swing, or any other arm-only variation. Record them as Bounce. If they matter later, add a wrist sensor.

**Also track:**

- **Misses / sets:** a jumping bout ended by a rope trip. Visible as an abrupt rhythm break, often with an odd jerk **[E]**.
- **Bout statistics:** duration, mean and peak jumps/min.
- **Flight time and estimated height:** h = g·t²/8.
- **Landing peak g:** a load proxy. Novices land harder [23].

### 5.2 Starting thresholds (all **[E]**, tune on recorded data)

| Parameter | Start value | Basis |
|---|---|---|
| Free-fall: \|a\| below | 0.4–0.5 g | Flight reads ~0 g. Leave margin for shank rotation |
| Minimum free-fall duration | 40–50 ms | Shortest rope flights are 0.07–0.09 s [16] |
| Maximum free-fall duration, single unders | ~0.26 s | Bounce flights ~0.10–0.25 s [5][19][20] |
| Double-under flight | ≥0.25 s, typically 0.28–0.33 s | [22] |
| Landing peak | > 2–2.5 g within 30 ms after free-fall | Tibial rope peaks 4.5–8.7 g [23]. Skating rule 25 m/s² [30] |
| Landing-to-landing interval, jumping bout | 0.2–0.8 s (75–300/min) | Rope 100–180 rpm [20]; alternating ÷2; DU ~0.5 s [22] |
| Bout start / end | ≥4 landings start a bout. Gap > 1.5 s ends it | – |
| Walking band at the ankle | 0.7–1.15 Hz per foot, no free-fall | [33] |
| Accelerometer / gyro range | ±16 g / ±2000 dps | [23][24][27] |

### 5.3 Recording protocol for the labelled video sessions

**Setup**

1. **Same placement every time.** Same ankle (write down L or R), same spot (lateral shank just above the ankle bone), same orientation (take a photo), strap tight enough not to wobble.
2. **Log raw data.** 200 Hz accelerometer and gyroscope with device timestamps, kept raw. Store per-session CSV or binary; do not log only the computed counts. Also note shoes, floor surface, rope type and weight, and body mass.
3. **Camera.**
   - One phone on a tripod, **side view** (sagittal), 3–4 m away, at hip height, landscape.
   - The whole body *and the rope* in frame.
   - **60 fps minimum, 120 fps if possible.** At 60 fps a 0.07 s flight is only ~4 frames **[C]**.
   - A second phone from the **front** helps a lot for skier/straddle and arm crosses. Good light. A floor that contrasts with the feet.

**Synchronisation**

- **Sync at start and end.** Stand still 5 s. Then do **3 sharp single-foot stomps with the sensor foot, ~1 s apart.** They are visible, audible and give large IMU spikes. Then stand still 5 s.
- Repeat the stomps at the very end. Two sync points let you correct clock drift between phone and device.
- Optionally show the web app's clock or sample counter on screen in the first frames.

**Calibration block (every session)**

- 10 s standing still: gravity vector.
- 10 basic bounces.
- 10 walking steps in a straight line: forward-axis estimate.

**Skill blocks**

- **30–60 s per block. 2–3 blocks per skill per session. 30–60 s standing rest between blocks.**
- **Say the skill name out loud** at the start of each block ("high knees", "double unders"). It goes into the video audio and makes labelling fast. Also say "miss" when the rope catches.
- Order: basic bounce, alternate step, boxer skip, skip step (whatever "skip jump" means to the jumper, recorded as its own block and described in the notes), shuffle (same), high knees, side straddle, skier, bell, scissors, heel taps, criss-cross, side swing, single-leg hops (each leg), double unders (singles between DUs are fine, but label them).
- Do each skill at a **comfortable pace and a fast pace**. In alternating skills, note which foot leads.

**Non-jump blocks**

- 60 s walking around the gym.
- 30 s standing.
- 30 s "fiddling": picking up the rope, untangling, drinking water.
- These are the negatives the walking/rest/jumping classifier needs.

**Free session**

- Then record **5–10 min of a natural workout** with no instructions. This is the realistic test set: keep it out of training.

**Labelling**

- Per-segment labels (start, end, skill) for everything.
- For at least some blocks of each skill, **per-landing timestamps** from video (frame of foot contact) as ground truth for counting and flight-time accuracy.
- A simple CSV `t_start, t_end, label, notes`, or a tool such as ELAN or Label Studio.

**Volume and splits**

- Aim for ≥3 sessions and ≥300 landings per Phase-1 class before trusting a classifier **[E]**.
- Evaluate leave-one-session-out [31].
- Report per-class confusion and **count error per 30 s**. That is the metric used for rope counters [29]. A useful bar: ≤2 per 30 s, which matches or beats the commercial systems in [29].

---

## 6. Coming-soon skills for the app (2026-12-21)

The Skills tab (`SKILL_CARDS` in `app/js/app.js`) lists 10 skills: bounce, double, mixed, alternate, highknees, boxer, shuffle, skier, jacks, crisscross. The jumper will film more skills to train the detector. This section picks the next cards, shown as "coming soon" until they are trained. They are labels and pictures only: nothing here is detected yet.

### 6.1 How they were chosen

- **Start:** the §1 skills the tab doesn't list. **Then:** footwork that recurs across fitness and PE lists: Crossrope's 15 exercises [7], Nike's 6 [37], Elite Jumps' top 10 [36], the JMU move sheet [6] and skip-hop's school skill list [35].
- **Competition sources say little here.** IJRU scores any footwork as level 0.5 (slow) or 1 (fast), names only the can-can, and does not score a basic double bounce or a basic side swing [3].
- **Kept** a skill if it appears in at least two fitness or PE lists, a gym jumper plausibly does it, and one ankle has a real chance to see it.
- **At most two cards are arm-only or advanced**, and they say so.
- **Skipped names the tab already covers:** forward shuffle (Shuffle), speed step and running in place (Alternate step), lateral jumps and slalom (Skier [35][37]), side straddle (Jumping jacks), crossover (Criss-cross).

### 6.2 Candidates checked

| Candidate | Other names | Sources | What one ankle sees | Decision |
|---|---|---|---|---|
| **Double bounce** | forward double bounce, rebound bounce | [3][35] | **Partial.** "Jump over the rope, then do a little bounce while the rope is above your head" [35]. Two landings per slow rope turn: a jump, then a smaller rebound. Without that big/small pattern it reads as a fast bounce and counts double **[E]**. | Add |
| **Bell** | front-to-back | [6][12][35] | **Feasible.** Forward/back bursts that flip sign every turn, with no change in foot angle (§3.2) **[E]**. skip-hop: about 30 cm forward and back [35] **[S]**. | Add |
| **Scissors** | forward straddle, front straddle | [6][12][35] | **Feasible.** A landing every turn plus a shank pitch that alternates (front foot flat, rear heel up) **[E]**. JMU switches every jump [6]; skip-hop goes through feet together between splits [35]. | Add |
| **Heel-toe taps** | heel to toe, heel toe step, heel and toe jumps, heel taps | [6][7][13][35][37] | **Partial.** Strong hops and light taps alternate while the foot reaches forward or back. Close to scissors, mummy kicks and the forward shuffle **[E]**. Names vary: Nike's version taps the back toe and front heel together, like scissors [37]. | Add |
| **Single-leg hops** | single foot, one-foot hop, hopping on one leg | [6][7][19][35][37] | **Partial.** On the band leg: a landing every turn with longer contact than a two-foot bounce (0.26–0.28 s vs 0.22 s) [19] **[S]**. On the other leg the band hangs with no impacts and looks like rest **[E]**. | Add |
| **Mummy kicks** | – | [7][36] | **Partial.** The band foot lands every 2nd turn and swings forward straight-legged on the turns between. Close to the forward shuffle [9] and heel taps **[E]**. | Add |
| **Twist** | half twist, full twist, half/full twister, twister | [6][7][35] | **Feasible.** The feet stay together while the toes swing between 2 and 10 o'clock [6]: about 120° per jump in the full twist and 60° in the half twist **[C]** (30° per clock hour). This is rotation about the shin's long axis, which no listed skill has **[E]**. | Add |
| **Cross feet** | X-foot cross, X, criss-cross feet | [6][35] | **Partial.** Side to side like jumping jacks, and the band foot ends in front on one cross and behind on the next **[E]**. Needs labelled data to tell it from jacks. | Add |
| **Side swing** | side swing to jump | [3][6][7][13] | **No (arms only).** The rope never passes under the feet. With no free-fall the band can keep it out of the jump count, but it can't confirm a side swing **[E]**. | Add, marked arm-only |
| **Triple under** | TU, triple swing | [1][3][38] | **Partial.** The longest flight of any skill. Rise 15.3 cm vs 5.2 cm for a single in 10 trained athletes [38] **[S]**, so flight ≈ 0.35 s vs 0.21 s **[C]** (t = √(8h/g)). That overlaps a big double under (0.28–0.33 s, §2), and the band can't count rope passes **[E]**. | Add, marked advanced |
| Can-can | – | [3][6][35] | Feasible. A 4-turn pattern on one leg: knee up, feet together, straight kick, feet together **[E]**. | Next in line. Intermediate (JMU "I" [6]) and missing from the fitness lists [7][36][37] |
| Skip step (2 hops per foot) | skip knees, kick-step, double tap | [8][12][13] | Partial. Landing pairs L, L, R, R (§3.2) **[E]**. | Not now. The tab's Alternate step card already calls the jogging step a "skip step". Confirm on video which one the jumper means (§1.2) |
| Forward shuffle | – | [6][9] | Partial (§3.2). | On the tab already (Shuffle) |
| 180 / 360 turn | half turn, full turn | [3][35][36] | Partial. The whole-body turn is a clear yaw event, but the side swing around it has no jumps, and backwards jumping after it looks like a bounce **[E]**. | Not now. Freestyle, rare in gym workouts |
| Backwards jumping | – | [6][7] | No. Only the rope direction changes. The feet bounce **[E]**. | Not needed: it already counts as Bounce |
| Power jump (high single) | a DU alias in §1; some use it for a high single **[E]** | – | Partial. A high bounce at bounce cadence: the hard pair in §3.3 **[E]**. | Not now. It would blur double-under detection |
| Crossed double under, side under, EB, toad, crougar | – | [3][7][35] | No: arm crosses. A toad lifts one leg over an arm, which shows only if it is the band leg **[E]**. | Not now. Arm tricks, mostly advanced |
| Frog (IJRU power skill), ribbet (squat bounce) | – | [3][6] | Frog: hands to the floor, a big orientation change. Ribbet: a crouched bounce **[E]**. | Not fitness footwork |
| Wounded duck, Dr. Pepper, rocker, pendulum, fling, grapevine, peek-a-boo, razzle dazzle | – | [6][35] | Various | Not now. School and award combos, rare in a gym |

### 6.3 Recommended cards

Ten cards, two of them flagged (side swing is arm-only, triple unders are advanced). Card text follows the voice of `SKILL_CARDS`.

| Key | Name | Card text (`how`) | One ankle | Phase-1 class until trained (§5.1) | Rope turns per band-foot landing |
|---|---|---|---|---|---|
| `doublebounce` | Double bounce | Two small hops for each slow rope pass: one over the rope, one while it's overhead. | Partial | Bounce (miscounts ×2) | ½ **[E]** |
| `bell` | Bell | Feet together, hopping forward and back over an imaginary line, like a bell swinging. | Feasible | Front–back | 1 |
| `scissors` | Scissors | Land with one foot forward and one back, then switch them on the next jump. | Feasible | Front–back | 1 |
| `heeltoe` | Heel-toe taps | Hop on one foot while the other taps its heel in front, then its toe behind. Then switch feet. | Partial | Front–back | 1 per contact, hops and taps **[E]** |
| `singleleg` | Single-leg hops | Hop on one foot with the other lifted behind you. Switch legs halfway. | Partial | Bounce (band leg). Unknown (other leg) | 1 (band leg). None seen (other leg) |
| `mummy` | Mummy kicks | Feet take turns kicking straight out in front, legs stiff and low, like a movie mummy. | Partial | Alternating step | 2 **[E]** |
| `twist` | Twist | Feet together, hips turn so your toes point left, then right, on each jump. | Feasible | Bounce | 1 |
| `crossfeet` | Cross feet | Like jumping jacks, but the feet cross instead of closing. Switch which foot is in front. | Partial | Lateral | 1 |
| `sideswing` | Side swing | Swing the rope beside you instead of jumping it, for active rest. The band can't see your arms. | No (arms only) | Not jumping | 0 |
| `triple` | Triple unders | Three rope passes in one big jump. Advanced: get double unders steady first. | Partial (advanced) | Double under (miscounts 3 as 2) | 3 |

| Key | Picture (one frame of the existing character) | What to film (§5.3 protocol) |
|---|---|---|
| `doublebounce` | Mid-rebound with feet together just off the floor and knees soft, handles at hip height, the rope high overhead at the top of its arc rather than at the feet. | 3 × 30 s with a slow rope. Say "double bounce" so it isn't labelled as a basic bounce. |
| `bell` | Feet together hopping forward over a short tape line on the floor, body upright, handles at hip height, the rope loop passing under the feet. | 3 × 30 s at a comfortable and a fast pace, with the side-view camera. |
| `scissors` | Just before landing with legs split front to back, right foot forward and flat, left foot back on its toes, handles at hip height, the rope under the feet. | 3 × 30 s at a comfortable and a fast pace, switching feet every jump. |
| `heeltoe` | Standing on the left foot with the right leg reaching forward, right heel on the floor and toes up, handles at hip height, the rope loop just behind the feet. | 3 × 30 s, starting once on each foot. Say so if you do heel-only taps. |
| `singleleg` | Hopping on the right foot with the left knee bent and the left foot lifted behind at shin height, handles at hip height, the rope passing under the right foot. | 2 × 30 s on the band leg and 2 × 30 s on the other leg, labelled separately. |
| `mummy` | Hopping on the left foot with the right leg kicked straight out in front at shin height and toes pulled up, handles at hip height, the rope under the left foot. | 3 × 30 s at a comfortable and a fast pace, starting once on each foot. |
| `twist` | In the air with feet together, hips and toes turned about 45° to one side while the chest and shoulders still face forward, handles at hip height, the rope under the feet. | 3 × 30 s: one set left–right (full twist), one set left–front–right–front (half twist). |
| `crossfeet` | Landing with the legs crossed at the shins, right foot in front of the left and feet close together, handles at hip height, the rope just under the feet. | 3 × 30 s. Say which foot crosses in front first. |
| `sideswing` | Standing with feet flat and together, both handles held together in front of the hips, the rope swinging in a loop beside the right side of the body. | 3 × 30 s with the feet still, plus 1 set of side swing then jump, so the model learns "not a jump". |
| `triple` | High in the air with knees slightly tucked, handles close to the hips, and three faint blurred rope loops around the body to show three passes. | 3 sets of as many triple unders as you can, singles between them are fine. Say "miss" when the rope catches. |

### 6.4 Caveats

- **Thin sources for two cards.** Crossrope names mummy kicks and the half and full twist but gives no written steps; its tutorials are videos [7]. The mummy kick definition comes from Elite Jumps ("kick one foot out like a mummy in the movies would walk") [36] and is otherwise common usage **[E]**. The twist definition is JMU's and skip-hop's twister [6][35]; that Crossrope means the same move is an assumption **[E]**. Confirm both on the first video.
- **Triple-under numbers rest on one small study.** 10 trained male athletes, metronome at 20 triples/min, motion capture and a force plate [38]. Its take-off velocity (0.98 m/s, which implies ~5 cm of rise **[C]**) doesn't match its 15.3 cm displacement. The study times its phases from the top of the head, so the displacement may include body extension. Treat ~0.35 s of flight as rough **[E]**.
- **Mummy kicks may be this jumper's "shuffle".** If the first shuffle video shows straight-leg kicks, merge the two cards instead of training both.
- **New footwork gets the §5.3 protocol:** same ankle, the skill name said aloud, a comfortable and a fast pace, and each lead foot for one-foot-at-a-time skills.

---

## References

1. IJRU Judging Manual, Speed: Counting. https://rules.ijru.sport/judging-manual/speed/counting
2. IJRU Competition Manual, The competitions (event list and durations). https://rules.ijru.sport/competition-manual/competitions
3. IJRU Judging Manual, Single Rope Freestyle: Difficulty. https://rules.ijru.sport/judging-manual/freestyle/single-rope/difficulty
4. Buddy Lee, *Jump Rope Training*, 2nd ed., Human Kinetics (excerpt: bounce step and alternate-foot step). https://us.humankinetics.com/blogs/excerpt/improve-overall-conditioning-with-these-basic-jump-rope-techniques
5. Buddy Lee, "Jump Rope Basics, Part 1: Preparation", *CrossFit Journal* 62, Oct 2007 (½–¾ in jump height, 120 → 200+ RPM). https://library.crossfit.com/premium/pdf/62_07_Jump_Rope_Basics.pdf
6. James Madison University Kinesiology, "Jump Rope Move Descriptions" (B1/B2/I levels). https://www.cisat.jmu.edu/kin/ejc/pdfs/jump%20rope%20move%20descriptions.pdf
7. Crossrope, "15 Fun Jump Rope Exercises to Boost Your Workout" (2025). https://crossrope.com/blogs/blog/15-fun-jump-rope-exercises-to-boost-your-workout
8. Jump Rope Dudes, "Learn the Jump Rope Boxer Skip in 5 Easy Steps". https://www.jumpropedudes.com/blog/jump-rope-boxer-skip-in-5-steps/ (see also Box Life Magazine's summary of the tutorial: https://boxlifemagazine.com/master-boxer-skip-jump-rope-technique/)
9. Jump Rope Dudes, "Jump Rope Forward Shuffle Tutorial: How to Shuffle in 4 Steps". https://www.jumpropedudes.com/blog/jump-rope-forward-shuffle-tutorial/
10. Jump Rope Dudes, "How to Jump Rope Like a Boxer: 5 Powerful Techniques". https://www.jumpropedudes.com/blog/how-to-jump-rope-like-a-boxer/
11. The Jump Rope Company (Chris Walker), "How to jump rope like a boxer?". https://thejumpropecoach.squarespace.com/faq/how-to-jump-rope-like-a-boxer
12. Johnny N, "Boxing Jump Rope Tricks", ExpertBoxing (2013). https://expertboxing.com/boxing-jump-rope-tricks
13. R. Harris, "6 Boxer Jump Rope Tricks For Beginners", FightCamp (2022). https://blog.joinfightcamp.com/boxing-equipment/6-boxer-jump-rope-tricks-for-beginners-boxing-training/
14. Physitrack, "Jump rope skipping – boxer shuffle". https://us.physitrack.com/home-exercise-video/jump-rope-skipping-%25e2%2580%2593-boxer-shuffle
15. S. Smith (workout by Dave Hunt, Crossrope), "Take Your Jump Rope Workouts to the Next Level", Military.com (2021): "150–180 rpm or about three rotations per second". https://www.military.com/military-fitness/workouts/taking-jump-rope-workouts-to-the-next-level
16. B.A. Gowitzke & L.A. Brown, "Kinetic components of rope skipping: a pilot study", ISBS Proceedings (1989). https://ojs.ub.uni-konstanz.de/cpa/article/view/2660/2491
17. Y. Lin et al., "The Influence of Different Rope Jumping Methods on Adolescents' Lower Limb Biomechanics during the Ground-Contact Phase", *Children* 9(5):721 (2022). https://pmc.ncbi.nlm.nih.gov/articles/PMC9139829/
18. J. Li et al., "Effects of Barefoot and Shod Conditions on the Kinematics and Kinetics of the Lower Extremities in Alternating Jump Rope Skipping", *Bioengineering* 10(10):1154 (2023). https://www.mdpi.com/2306-5354/10/10/1154
19. T. Kaewjaratwilai, N. Makaje, M. Chottidao, "Are There Sex Differences in Lower-Limb Biomechanics and Muscle Activation During Rope Jumping in Muay Thai Athletes?", *Sports* 13(11):410 (2025). https://www.mdpi.com/2075-4663/13/11/410
20. Q. Zhou et al., "Biomechanical Analysis of Cycle-Tempo Effects on Motor Control Among Jump Rope Elites", *Bioengineering* 12(2):162 (2025). https://www.mdpi.com/2306-5354/12/2/162
21. J. Kang et al., "Case Report: Asymmetric and hierarchical control in world-record rope skipping", *Frontiers in Psychology* 16:1697856 (2025). https://pmc.ncbi.nlm.nih.gov/articles/PMC12672349/
22. D.Y. Kim et al., "Analysis of Kinematics and Kinetics According to Skill Level and Sex in Double-under Jump Rope Technique", *Korean Journal of Sport Biomechanics* 27(3):171–179 (2017), doi:10.5103/KJSB.2017.27.3.171. https://koreascience.kr/article/JAKO201731063313645.pdf. Note: Table 3 ("flight time") repeats the P1 values of Table 2, so flight here is computed as P3+P4 (take-off → apex → landing) and contact as P1+P2.
23. B.N. Felix, S.P. McLean, J. Smith, "Analyzing Performance of Skilled and Unskilled Jump Ropers During a Two-footed Jumping Task", *Int J Exerc Sci: Conference Proceedings* 2(7) (2015). https://digitalcommons.wku.edu/ijesab/vol2/iss7/39
24. R.P. van Middelaar et al., "3D Tibial Acceleration and Consideration of 3D Angular Motion Using IMUs on Peak Tibial Acceleration and Impulse in Running", *Med Sci Sports Exerc* 55(12) (2023). https://pmc.ncbi.nlm.nih.gov/articles/PMC10662620
25. A. Reiss, "PAMAP2 Physical Activity Monitoring" dataset, UCI ML Repository (2012). https://archive.ics.uci.edu/dataset/231
26. M. Arif & A. Kattan, "Physical Activities Monitoring Using Wearable Acceleration Sensors Attached to the Body", *PLoS ONE* 10(7):e0130851 (2015). https://pmc.ncbi.nlm.nih.gov/articles/PMC4512690/
27. H. Leutheuser, D. Schuldhaus, B. Eskofier, "Hierarchical, Multi-Sensor Based Classification of Daily Life Activities" (DaLiAc), *PLoS ONE* 8(10):e75196 (2013). https://pmc.ncbi.nlm.nih.gov/articles/PMC3793992/
28. A. Soro et al., "Recognition and Repetition Counting for Complex Physical Exercises with Deep Learning", *Sensors* 19(3):714 (2019). https://www.mdpi.com/1424-8220/19/3/714
29. X. Hou & C. Liu, "Rope Jumping Strength Monitoring on Smart Devices via Passive Acoustic Sensing", *Sensors* 22(24):9739 (2022). https://www.mdpi.com/1424-8220/22/24/9739
30. D.A. Bruening et al., "A sport-specific wearable jump monitor for figure skating", *PLoS ONE* 13(11):e0206162 (2018). https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0206162
31. M. Jauhiainen & M. Jones, "Using Machine Learning to Classify Volleyball Jumps", NTSPORT'22 workshop at MobileHCI'22, CEUR-WS Vol-3267 (2022). https://ceur-ws.org/Vol-3267/paper1.pdf
32. K. MacDonald et al., "Validation of an inertial measurement unit for the measurement of jump count and height", *Physical Therapy in Sport* (2017). https://www.sciencedirect.com/science/article/abs/pii/S1466853X16302061. Numbers taken from "Use, Validity and Reliability of Inertial Movement Units in Volleyball: Systematic Review", https://pmc.ncbi.nlm.nih.gov/articles/PMC10142445/
33. M. Straczkiewicz, E.J. Huang, J.-P. Onnela, "A 'one-size-fits-most' walking recognition method for smartphones, smartwatches, and wearable accelerometers", arXiv:2207.07443. https://arxiv.org/abs/2207.07443
34. IJRU Judging Manual, Speed (human and AI judge score validity). https://rules.ijru.sport/judging-manual/speed/
35. skip-hop, "Skipping Skills for Schools: Every Skill and Game" (72 skills with skip-hop award levels; no date). https://www.skip-hop.co.uk/advanced-individual-skipping-skills/
36. Elite Jumps, "Top 10 Jump Rope Tricks: Beginner to Advanced". https://elitejumps.co/blogs/guides/top-10-fundamental-jump-rope-tricks-from-beginner-to-advanced
37. Nike (Brian Nunez, Nike Master Trainer), "Six Ways to Use a Jump Rope" (no date). https://www.nike.com/gb/training/how-to-jump-rope
38. Y. Tian, "Biomechanical Properties of Multi-Swing and Single-Swing Rope Skipping Actions", *Molecular & Cellular Biomechanics* 18(1) (2021), doi:10.32604/mcb.2021.014394. https://file.techscience.com/ueditor/files/TSP_MCB-18-1/TSP_MCB_14394/TSP_MCB_14394.pdf. Note: Table 3 gives maximum vertical displacement 5.23 ± 1.21 cm (single swing) and 15.34 ± 1.11 cm (triple swing); flight here is computed from those with t = √(8h/g).
