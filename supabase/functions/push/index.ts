// Subsea Control Handover - Web Push sender (Supabase Edge Function).
//
// Replaces the Cloudflare Worker used by the Instruments app, so the whole
// system runs on Supabase + GitHub Pages (no third server).
//
// The database (push_send -> net.http_post) calls this with:
//   headers: { "x-push-secret": <PUSH_SECRET> }
//   body:    { subscriptions: [{endpoint,p256dh,auth}], message: {title,body,url,tag,id} }
// It encrypts and delivers each message (VAPID + aes128gcm, via web-push), and
// removes dead subscriptions by calling the public push_gone() RPC.
//
// Deploy:  supabase functions deploy push   (or paste in the Dashboard editor)
// Secrets (Dashboard -> Edge Functions -> push -> Secrets, or `supabase secrets set`):
//   PUSH_SECRET       - the same value as private.settings.push_secret
//   VAPID_PUBLIC_KEY  - your VAPID public key  (also goes in js/config.js)
//   VAPID_PRIVATE_KEY - your VAPID private key (keep secret)
//   VAPID_SUBJECT     - "mailto:you@example.com"
// SUPABASE_URL and SUPABASE_ANON_KEY are provided automatically.

import webpush from "npm:web-push@3.6.7";

const PUSH_SECRET = Deno.env.get("PUSH_SECRET") ?? "";
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
}

function json(status: number, obj: unknown) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}

async function reportGone(endpoints: string[]) {
  if (!endpoints.length || !SB_URL || !SB_ANON) return;
  try {
    await fetch(`${SB_URL}/rest/v1/rpc/push_gone`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SB_ANON, Authorization: `Bearer ${SB_ANON}` },
      body: JSON.stringify({ p_secret: PUSH_SECRET, p_endpoints: endpoints }),
    });
  } catch (_e) { /* best effort */ }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  if (!PUSH_SECRET || req.headers.get("x-push-secret") !== PUSH_SECRET) return json(401, { error: "unauthorized" });
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return json(500, { error: "VAPID keys not set" });

  let payload: { subscriptions?: Array<{ endpoint: string; p256dh: string; auth: string }>; message?: unknown };
  try { payload = await req.json(); } catch { return json(400, { error: "bad json" }); }

  const subs = payload.subscriptions ?? [];
  const body = JSON.stringify(payload.message ?? {});
  const gone: string[] = [];
  let sent = 0;

  await Promise.all(subs.map(async (s) => {
    if (!s || !s.endpoint || !s.p256dh || !s.auth) return;
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        body,
        { TTL: 60 * 60 * 12 },
      );
      sent++;
    } catch (err: unknown) {
      const code = (err as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) gone.push(s.endpoint);
    }
  }));

  await reportGone(gone);
  return json(200, { ok: true, sent, gone: gone.length });
});
