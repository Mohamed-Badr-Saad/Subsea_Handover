# Subsea Control Handover (PWA)

Daily handovers and SCM/EDU equipment-status registers for the **Rashpetco Subsea Control Department**.

- PWA (installable on phones), hosted on **GitHub Pages**
- Data + auth in **Supabase** (Row Level Security)
- Phone notifications via a **Supabase Edge Function**; daily keep-alive via **GitHub Actions**
- Excel import/export for handovers and every register; blank templates in `templates/`

See **[SETUP.md](SETUP.md)** for full setup (Supabase, config, Pages, push).

## Registers
SCM Operational · SCM Spare · EDU Operational · EDU Spare · EDU SDA Connections —
each a filterable table (a filter on every column), with add/edit/delete and import/export.

## Ownership
Anyone signed in can add rows; you edit/delete only what you added; an administrator can
edit/delete anything and amend the change history.

Built for Rashpetco · Developed by Mohamed Badr.
