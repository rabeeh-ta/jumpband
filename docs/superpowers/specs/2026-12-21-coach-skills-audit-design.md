# Coach card, coming-soon skills, and phone audit fixes

Status: approved in conversation on 2026-12-21. Built by parallel subagents, merged on `main`.

## Why

A UI/UX audit of the installed app on a real phone (Galaxy S23 Ultra, Chrome WebAPK,
viewport 384 × 775 CSS px, DPR 2.81, dark theme) found the Today coach card jumping in size and
cramping its character. The owner likes the coach's changing text and wants more of it, wants new
pictures (made with the `agy` CLI), and wants the Skills tab to list new skills as "coming soon"
because they will record videos to train them.

## Goals

1. **Coach card**
   - **Fixed height.** Measured on the phone: 176–254 px, depending on the message. Everything
     below jumps, and during a session the message flips between "Set N…" and "Resting…" all the
     time.
   - **Bigger character, never cropped.** Today only 132 of 172 px show and the text gets 188 of
     344 px. Aim for about 40% of the card.
   - **More coaching**, using only numbers the app already has.
   - **One pose per situation.**
   - **Calm changes.** Text fades when the message changes, and never flickers on the 1 s re-render.
2. **Coach pictures**
   - About 6 poses of the existing character, in the style of `app/assets/skills/*.png`, made with
     `agy`.
   - Saved as `app/assets/coach/<pose>.png`: `strap`, `phone`, `ready`, `jump`, `rest`, `win`.
3. **Lighter images.** The 13 skill sprites are 512 px, about 150 KB each (1.9 MB in all), and are
   shown at about 88 × 104 CSS px. On the phone, the welcome hero and skill tiles drew half-loaded.
   Shrink them to fit their largest display size × 3 DPR. Keep the file names, so no code changes.
4. **Coming-soon skills**
   - Research skills the app doesn't list yet. The research base is `docs/jump-rope-skills.md`.
   - Add them to the Skills tab with a "coming soon" tag, along with the existing "learning" ones,
     which mean the same thing.
   - Each new skill gets a picture.
5. **Audit fixes**
   - **Profile:** use the Google name and photo when the profile's own name is empty.
   - **Account on Profile:** when signed in, show one compact line linking to Settings, not the
     whole card. While signed out, Profile keeps the full sign-in card.
   - **Settings subtitle:** no longer only about Bluetooth.
   - **Coach button:** the call-to-action is at least 44 px tall.
   - **Session with 0 jumps:** charts show a clear empty state, not an 80–160 axis with a line
     under it.
   - **Palette names:** wrap instead of being cut off.
   - **History:** mention backup when signed in.

## Non-goals and anti-goals

- No new detection features: "coming soon" skills are labels and pictures until they are trained.
- The coach never shows a number the app didn't measure, and never claims a skill is detected
  when it isn't.
- No new dependencies, frameworks or build step: plain JS and CSS in `app/`.
- No layout shift on Today while recording.

## Approach (chosen)

Parallel subagents, each in its own git worktree, merged on `main` by the lead. One builder per
area, so no two agents edit the same lines:

| Agent | Owns |
|---|---|
| Coach | `coach()`, the coach markup and components-page sample in `app/js/app.js`, the `.coach*` CSS |
| Audit | Profile header, account card, Settings / History text, session chart empty states, palette CSS |
| Pictures | `app/assets/coach/*`, slimmed PNGs, and new skill pictures after the research |
| Research | `docs/jump-rope-skills.md` (adds the coming-soon list) |

The lead adds the skill cards from the research, bumps the `app/sw.js` cache once, tests,
deploys and checks on the phone.

Other options considered: one agent doing everything in sequence (slower, with no gain), and
agents sharing one tree (their edits to `app.js` would collide).
