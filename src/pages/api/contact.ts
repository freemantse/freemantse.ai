/**
 * POST /api/contact: the only on-demand route (a Cloudflare Worker).
 * 1. validate fields and a honeypot
 * 2. rate-limit by IP, then verify the Cloudflare Turnstile token (anti-spam)
 * 3. send the message to my inbox with Cloudflare Email Sending (a Worker binding, no API key)
 */
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "x-content-type-options": "nosniff" } });

const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
/** one line only: the name goes into the email's Subject and Reply-To headers */
const oneLine = (s: string) => s.replace(/[\x00-\x1f\x7f]+/g, " ").trim();

export const POST: APIRoute = async ({ request }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "bad request" }, 400);
  }

  // bots fill every field; humans never see this one
  if (clean(form.get("website"), 200)) return json({ ok: true });

  const name = oneLine(clean(form.get("name"), 120));
  const email = clean(form.get("email"), 200);
  const message = clean(form.get("message"), 5000);
  if (!name || !email || message.length < 2) return json({ ok: false, error: "please fill in every field" }, 422);
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email)) return json({ ok: false, error: "that email doesn't look right" }, 422);

  // counted before the Turnstile call, so a flood costs no outbound requests either
  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  if (env.CONTACT_LIMITER && !(await env.CONTACT_LIMITER.limit({ key: ip || "unknown" })).success) {
    return json({ ok: false, error: "too many messages, please try again in a minute" }, 429);
  }

  const secret = env.TURNSTILE_SECRET;
  const hostnames = new Set(
    (env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
  );
  if (!secret || hostnames.size === 0) return json({ ok: false, error: "contact form isn't configured yet" }, 503);
  const token = String(form.get("cf-turnstile-response") ?? "");
  if (!token || token.length > 2048) return json({ ok: false, error: "please complete the anti-spam check" }, 400);

  // fail closed: a network error, timeout, non-2xx or non-JSON reply counts as a failed check
  let outcome: { success?: boolean; action?: string; hostname?: string };
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: ip,
      }),
    });
    if (!r.ok) throw new Error(`siteverify ${r.status}`);
    outcome = await r.json();
  } catch {
    return json({ ok: false, error: "anti-spam check failed, please retry" }, 403);
  }
  // the token must come from this site's contact widget. Cloudflare's local test keys return a
  // placeholder action and hostname, so those two are only checked in production builds.
  const strict = !import.meta.env.DEV;
  if (!outcome.success || (strict && (outcome.action !== "contact" || !hostnames.has(outcome.hostname ?? "")))) {
    return json({ ok: false, error: "anti-spam check failed, please retry" }, 403);
  }

  const { EMAIL, CONTACT_TO, CONTACT_FROM } = env;
  if (!EMAIL || !CONTACT_TO || !CONTACT_FROM) return json({ ok: false, error: "email delivery isn't configured yet" }, 503);
  try {
    await EMAIL.send({
      from: { email: CONTACT_FROM, name: "freemantse.ai" },
      to: CONTACT_TO,
      replyTo: { email, name },
      subject: `[freemantse.ai] message from ${name}`,
      text: `From: ${name} <${email}>\n\n${message}\n\n— sent from freemantse.ai/contact`,
    });
  } catch (e) {
    console.error("contact email failed", (e as { code?: string }).code, (e as Error).message);
    return json({ ok: false, error: "couldn't send right now" }, 502);
  }
  return json({ ok: true });
};

export const ALL: APIRoute = () => json({ ok: false, error: "method not allowed" }, 405);
