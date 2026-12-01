/**
 * POST /api/contact: the only on-demand route (a Cloudflare Worker).
 * 1. validate fields and a honeypot
 * 2. verify the Cloudflare Turnstile token (anti-spam)
 * 3. send the message to my inbox with Cloudflare Email Sending (a Worker binding, no API key)
 */
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);

export const POST: APIRoute = async ({ request }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "bad request" }, 400);
  }

  // bots fill every field; humans never see this one
  if (clean(form.get("website"), 200)) return json({ ok: true });

  const name = clean(form.get("name"), 120);
  const email = clean(form.get("email"), 200);
  const message = clean(form.get("message"), 5000);
  if (!name || !email || message.length < 2) return json({ ok: false, error: "please fill in every field" }, 422);
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email)) return json({ ok: false, error: "that email doesn't look right" }, 422);

  const secret = env.TURNSTILE_SECRET;
  if (!secret) return json({ ok: false, error: "contact form isn't configured yet" }, 503);
  const token = clean(form.get("cf-turnstile-response"), 4096);
  if (!token) return json({ ok: false, error: "please complete the anti-spam check" }, 400);

  const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({
      secret,
      response: token,
      remoteip: request.headers.get("CF-Connecting-IP") ?? "",
    }),
  });
  const outcome = (await verify.json().catch(() => ({}))) as { success?: boolean };
  if (!outcome.success) return json({ ok: false, error: "anti-spam check failed, please retry" }, 403);

  if (!env.EMAIL) return json({ ok: false, error: "email delivery isn't configured yet" }, 503);
  try {
    await env.EMAIL.send({
      from: { email: env.CONTACT_FROM ?? "contact@freemantse.ai", name: "freemantse.ai" },
      to: env.CONTACT_TO ?? "szeboktse@gmail.com",
      replyTo: { email, name: name || email },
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
