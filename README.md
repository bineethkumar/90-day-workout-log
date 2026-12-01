# 90-Day Workout Log

A phone-first workout tracker for a 90-day fat-loss plan, built so a group of friends can train together and compete on a points leaderboard.

## Features
- Email sign-up and login (Supabase Auth); each person gets their own private 90-day log
- Autosave on every keystroke, with a saved/offline indicator and local backup until the server confirms
- Per-exercise "done" marks, a day progress strip, and auto-completion when every exercise is ticked
- Built-in timers: plank hold countdown (fills in seconds), auto rest timer after each set, cardio stopwatch (fills in minutes), guided interval session with beeps and vibration; screen stays awake while a timer runs
- Installable as an app (PWA): home-screen icon, full-screen launch, offline app shell, Install button on Android/Chrome and Add to Home Screen steps on iPhone
- XP and 10 levels (Rookie to Mythic), 12 unlockable badges, personal-record alerts with toasts and confetti
- Dark app-style UI: hero progress ring, week strip, bottom tab bar, chase-the-leader prompts on the leaderboard
- Fuel: daily meal plan for 8 pm trainers (Indian and American options), swap any meal, protein tracker that ticks the Protein habit
- Exercise how-to drawings, weekly weight/waist check-ins with a chart
- Leaderboard (this week / all time) with points computed in the database

## Points
| Action | Points |
|---|---|
| Finish a training day | 10 |
| Each set logged (max 16/day) | 1 |
| Cardio minutes logged | 3 |
| Each daily habit ticked (4 max) | 2 |
| Full week, all 6 training days | 15 bonus |

## Stack
Static HTML/CSS/JS (no build step) + Supabase (Postgres, Auth, row level security). Deploys as-is on Vercel.

## Setup
1. Run `supabase/schema.sql` in the Supabase SQL editor (already applied to the live project).
2. Put the project URL and anon key in `config.js` (safe to expose; RLS protects data).
3. In Supabase → Authentication → URL Configuration, set the Site URL to your Vercel URL so confirmation emails link back to the app.
4. Import the repo on Vercel. Framework preset: Other. No build command, output directory `.`.
