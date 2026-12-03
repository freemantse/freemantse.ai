/// <reference types="astro/client" />

// Minimal typing for the Cloudflare Workers runtime env used by /api/contact.
// (Full runtime types clash with the DOM lib used by the client scripts.)
declare module "cloudflare:workers" {
  interface EmailAddress {
    email: string;
    name: string;
  }
  export const env: {
    TURNSTILE_SECRET?: string;
    /** comma-separated hostnames a Turnstile token may come from (wrangler.jsonc vars, .dev.vars locally) */
    TURNSTILE_HOSTNAMES?: string;
    CONTACT_TO?: string;
    CONTACT_FROM?: string;
    /** Workers rate limiter (wrangler.jsonc → ratelimits) */
    CONTACT_LIMITER?: {
      limit(options: { key: string }): Promise<{ success: boolean }>;
    };
    /** Cloudflare Email Sending binding (wrangler.jsonc → send_email) */
    EMAIL?: {
      send(message: {
        to: string | EmailAddress | (string | EmailAddress)[];
        from: string | EmailAddress;
        subject: string;
        text?: string;
        html?: string;
        replyTo?: string | EmailAddress;
      }): Promise<{ messageId: string }>;
    };
  };
}

interface ImportMetaEnv {
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
}
