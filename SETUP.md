# Subsea Control Handover — setup guide

A Progressive Web App (PWA) for the **Rashpetco Subsea Control Department**:

- **Daily handovers** — the weekly handover sheet (Date → Main Activities + numbered Notes), with Excel import/export and an empty template.
- **Equipment registers** — SCM Operational, SCM Spare, EDU Operational, EDU Spare, and EDU SDA Connections. Each is a filterable table (a filter on **every** column), with per-row add/edit/delete and Excel import/export.
- **Ownership** — anyone signed in can add rows; you can edit/delete only what **you** added; an **administrator** can edit/delete anything and amend the change history.
- Hosted on **GitHub Pages**, data in a **new Supabase** project, phone notifications via a **Supabase Edge Function**, and a **GitHub Actions** daily keep-alive.

It is a separate app from the Instruments (I&C) Plant Handover app — its own repo and its own Supabase project.

---

## 1. Create the Supabase project

1. Go to <https://supabase.com> → **New project** (choose a region near you, e.g. Frankfurt/Paris). Save the database password somewhere safe — it is **not** used by the app.
2. **Authentication → Providers → Email**: turn **OFF** "Confirm email" (logins are internal addresses, no mail is sent).
3. **SQL Editor → New query**: paste and run, in order:
   - `supabase/migrations/20261216000001_schema.sql`
   - `supabase/migrations/20261216000002_push.sql`
   - `supabase/migrations/20261216000003_seed.sql`  *(edit the names first — see below)*
4. In `20261216000003_seed.sql`, edit the staff list to your real team **and add your own name** so you can sign in. The **first** person to sign in and set a password automatically becomes the administrator.

## 2. Point the app at your project

Open **`js/config.js`** and fill in (from Supabase → **Project Settings → API**):

```js
supabaseUrl: "https://YOURREF.supabase.co",
supabaseKey: "YOUR_PUBLISHABLE_ANON_KEY",
```

Only the project URL and the **publishable (anon) key** go here — both are public. Never put the database password or a service key in the app.

## 3. Put it on GitHub Pages

1. Create a new GitHub repo (e.g. `Subsea_Handover`) and push this `subsea-control` folder as the repo root.
2. Repo **Settings → Pages → Build and deployment → Source = GitHub Actions**. The included `.github/workflows/deploy-pages.yml` publishes on every push to `main`.
   *(Or, simplest: Source = "Deploy from a branch" → `main` → `/root`. Both work — all paths in the app are relative.)*
3. Your app will be live at `https://<you>.github.io/<repo>/`.

## 4. Keep the free project awake (daily)

Supabase free projects pause after ~7 days of no traffic. The included `.github/workflows/keepalive.yml` pings it once a day. Add two repo secrets (**Settings → Secrets and variables → Actions**):

- `SUPABASE_URL` — `https://YOURREF.supabase.co`
- `SUPABASE_ANON_KEY` — the same publishable key as in `config.js`

## 5. Phone notifications (optional but recommended)

Push needs VAPID keys and the small edge function in `supabase/functions/push`.

1. **Generate VAPID keys** (any machine with Node): `npx web-push generate-vapid-keys`. You get a **public** and a **private** key.
2. Put the **public** key in `js/config.js` → `vapidPublicKey`.
3. **Deploy the edge function** — either:
   - CLI: `supabase functions deploy push --project-ref YOURREF`, or
   - Dashboard → **Edge Functions → Deploy a new function** → name it `push` → paste `supabase/functions/push/index.ts`.
4. **Edge function secrets** (Dashboard → Edge Functions → push → Secrets, or `supabase secrets set`):
   - `PUSH_SECRET` — run in SQL Editor: `select value from private.settings where key = 'push_secret';` and paste that value.
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (e.g. `mailto:you@rashpetco.com`).
5. **Tell the database where the function is** — in SQL Editor:
   ```sql
   update private.settings
     set value = 'https://YOURREF.supabase.co/functions/v1/push'
     where key = 'push_url';
   ```
   (The migration inserts a `PROJECT_REF` placeholder; this line fixes it.)

If you skip push, the in-app Notifications feed still works; phones just won't get background alerts.

## 6. First run & the starting data

1. Open the app, pick your name, set a password → you become the administrator.
2. **Administration → Load starting data** imports everything from the sheets you provided (SCM/EDU registers + the 44 handover sheets) in one click. *(Or import the Excel files yourself — see below.)*
3. Add the rest of the team under **Administration → Add person**.

## Importing & exporting Excel

- **Handovers** — Handovers → Import. Each date sheet in a workbook becomes one handover. Use `Subsea_Handover_template.xlsx` for new ones.
- **Registers** — open a register → Import. Headers must match the register's columns (the exported file and `Subsea_Registers_template.xlsx` already do). "Replace imported rows" refreshes the sheet data while keeping rows people added by hand. Export gives you the current data as `.xlsx`.

## Files

```
index.html, manifest.webmanifest, sw.js
css/app.css
js/  config.js i18n.js registers.js core.js store.js seed-data.js views.js push.js app.js
     vendor/ supabase.js xlsx.full.min.js
img/ (icons + Rashpetco/Shell logos)
supabase/migrations/ (3 SQL files)   supabase/functions/push/ (edge function)
.github/workflows/ (deploy-pages.yml, keepalive.yml)
```

## Security notes

- Row Level Security enforces the ownership rules in the database, not just the app.
- The publishable/anon key is public by design; the service key and DB password are **never** in the app or repo.
- Backups/exports contain real plant data — keep them private.
