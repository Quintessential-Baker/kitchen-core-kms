// supabase/functions/core-daily-alerts/index.ts — Kitchen Core push alerts (Apple APNs).
//
// Runs on a schedule (pg_cron, see supabase/push_notifications.sql) and sends alerts to
// every iPhone / iPad in core_push_devices:
//   ?run=morning    leftovers / day-dot tags that expire today or are past their use-by date
//   ?run=afternoon  on a service day, today's HACCP temperature log has not been saved yet
//   ?run=test       a test alert, to check the setup
// Nothing is sent when there is nothing to report.
//
// Every call must send the header  x-cron-secret: <CRON_SECRET>.
// Deploy with:  supabase functions deploy core-daily-alerts --no-verify-jwt
//
// Secrets (Supabase dashboard → Edge Functions → Secrets):
//   CRON_SECRET        any long random text; the schedule sends it in x-cron-secret
//   APNS_KEY_ID        10-character Key ID of the .p8 key from developer.apple.com
//   APNS_TEAM_ID       10-character Apple Developer Team ID
//   APNS_PRIVATE_KEY   full text of the AuthKey_XXXXXXXXXX.p8 file
//   APNS_BUNDLE_ID     com.quintessentialbaker.butlerkms (capacitor.config.json → appId)
//   APNS_ENV           "development" for Xcode debug builds, "production" for TestFlight / App Store
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5";

const TIME_ZONE = "America/New_York"; // Butler, PA
const SERVICE_WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Fri"]);

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

function localToday(): { date: string; weekday: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, weekday: get("weekday") };
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

let cachedJwt = { token: "", at: 0 };
async function apnsJwt(keyId: string, teamId: string, pem: string): Promise<string> {
  // Apple accepts a provider token for up to 60 minutes; refresh every 50.
  if (cachedJwt.token && Date.now() - cachedJwt.at < 50 * 60 * 1000) return cachedJwt.token;
  const key = await importPKCS8(pem.replace(/\\n/g, "\n").trim(), "ES256");
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: keyId })
    .setIssuer(teamId)
    .setIssuedAt()
    .sign(key);
  cachedJwt = { token, at: Date.now() };
  return token;
}

type Alert = { title: string; body: string; tab: string };

// deno-lint-ignore no-explicit-any
async function buildAlerts(sb: any, run: string): Promise<Alert[]> {
  const today = localToday();

  if (run === "test") {
    return [{ title: "Kitchen Core test alert", body: "Push alerts are working on this device.", tab: "inventory" }];
  }

  if (run === "morning") {
    const { data: tags, error } = await sb
      .from("core_storage_tags")
      .select("item_name, use_by_date")
      .eq("status", "ACTIVE")
      .lte("use_by_date", today.date)
      .order("use_by_date");
    if (error) throw new Error(error.message);
    const list = tags || [];
    if (!list.length) return [];
    const overdue = list.filter((t: { use_by_date: string }) => t.use_by_date < today.date).length;
    const dueToday = list.length - overdue;
    const names = list.slice(0, 3).map((t: { item_name: string }) => t.item_name).join(", ");
    const more = list.length > 3 ? ` and ${list.length - 3} more` : "";
    const parts = [];
    if (dueToday) parts.push(`${dueToday} expire${dueToday === 1 ? "s" : ""} today`);
    if (overdue) parts.push(`${overdue} past use-by`);
    return [{
      title: "Leftover tags to check",
      body: `${parts.join(", ")}: ${names}${more}. Use or discard them in Leftovers, Tags & Waste.`,
      tab: "tags",
    }];
  }

  if (run === "afternoon") {
    // A service day is a day on the menu plan, or Mon / Tue / Wed / Fri when the plan has no entry.
    const { data: menu, error: menuErr } = await sb
      .from("core_menu_plan").select("service_date").eq("service_date", today.date).limit(1);
    if (menuErr) throw new Error(menuErr.message);
    const serviceDay = (menu && menu.length > 0) || SERVICE_WEEKDAYS.has(today.weekday);
    if (!serviceDay) return [];
    const { data: logs, error } = await sb
      .from("core_temp_logs").select("log_date").eq("log_date", today.date).limit(1);
    if (error) throw new Error(error.message);
    if (logs && logs.length) return [];
    return [{
      title: "Temperature log not saved",
      body: "Today's HACCP temperature log hasn't been entered yet. Add it in Temps & Cleaning.",
      tab: "temps",
    }];
  }

  throw new Error("Unknown run: use morning, afternoon or test");
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET") || "";
  const given = req.headers.get("x-cron-secret") || "";
  if (!secret || !safeEqual(given, secret)) return json({ ok: false, error: "Not allowed" }, 401);

  try {
    const run = new URL(req.url).searchParams.get("run") || "morning";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const alerts = await buildAlerts(sb, run);
    if (!alerts.length) return json({ ok: true, run, sent: 0, note: "Nothing to report" });

    const keyId = Deno.env.get("APNS_KEY_ID");
    const teamId = Deno.env.get("APNS_TEAM_ID");
    const pem = Deno.env.get("APNS_PRIVATE_KEY");
    const bundleId = Deno.env.get("APNS_BUNDLE_ID");
    if (!keyId || !teamId || !pem || !bundleId) return json({ ok: false, error: "APNs secrets not configured" }, 500);
    const host = Deno.env.get("APNS_ENV") === "development"
      ? "https://api.sandbox.push.apple.com"
      : "https://api.push.apple.com";

    const { data: devices, error } = await sb.from("core_push_devices").select("token").eq("platform", "ios");
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!devices || !devices.length) return json({ ok: true, run, sent: 0, note: "No registered devices" });

    const jwt = await apnsJwt(keyId, teamId, pem);
    let sent = 0;
    const stale = new Set<string>();
    for (const alert of alerts) {
      const payload = JSON.stringify({
        aps: { alert: { title: alert.title.slice(0, 120), body: alert.body.slice(0, 400) }, sound: "default" },
        // Top-level key: the app reads it from the notification's userInfo to open that tab.
        tab: alert.tab,
      });
      await Promise.all(devices.map(async (d: { token: string }) => {
        const res = await fetch(`${host}/3/device/${d.token}`, {
          method: "POST",
          headers: {
            authorization: `bearer ${jwt}`,
            "apns-topic": bundleId,
            "apns-push-type": "alert",
            "apns-priority": "10",
            "content-type": "application/json",
          },
          body: payload,
        });
        if (res.ok) { sent++; return; }
        const reason = (await res.json().catch(() => ({}))).reason || "";
        if (res.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered") stale.add(d.token);
        else console.warn("APNs error", res.status, reason);
      }));
    }

    if (stale.size) await sb.from("core_push_devices").delete().in("token", [...stale]);
    return json({ ok: true, run, sent, removed: stale.size });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
