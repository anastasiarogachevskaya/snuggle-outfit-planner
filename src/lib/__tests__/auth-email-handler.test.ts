// @ts-expect-error bun:test is provided by the bun test runner
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Route } from "@/routes/lovable/email/auth/webhook";

const TEST_API_KEY = "test-only-auth-email-key";
const SEND_URL = "https://email.example.test/v1/messaging/email/send";
const PREPARE_URL = "https://email.example.test/v1/messaging/email/prepare-uploads";
const originalFetch = globalThis.fetch;
const originalApiKey = process.env["LOVABLE_API_KEY"];
const originalSendUrl = process.env["LOVABLE_SEND_URL"];

const AUTH_CASES = [
  { actionType: "signup", subject: "Confirm your email" },
  { actionType: "invite", subject: "You've been invited" },
  { actionType: "magiclink", subject: "Your login link" },
  { actionType: "recovery", subject: "Reset your password" },
  { actionType: "email_change", subject: "Confirm your new email" },
  { actionType: "reauthentication", subject: "Your verification code" },
] as const;

type AuthAction = (typeof AUTH_CASES)[number]["actionType"];
type CapturedSend = {
  url: string;
  idempotencyKey: string | null;
  payload: Record<string, unknown>;
};

let sends: CapturedSend[] = [];
let prepareRequests = 0;

async function signedRequest(actionType: AuthAction, invalidSignature = false) {
  const body = JSON.stringify({
    version: "1",
    type: "auth",
    run_id: `run-${actionType}`,
    data: {
      action_type: actionType,
      email: "parent@example.test",
      url: "https://layerly.online/auth/confirm?token=test",
      old_email: "before@example.test",
      new_email: "after@example.test",
      site_url: "https://layerly.online",
      token: "123456",
      new_token: "654321",
    },
  });
  const timestamp = Date.now().toString();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(TEST_API_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${body}`),
  );
  const digest = Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  return new Request("https://layerly.online/lovable/email/auth/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-lovable-timestamp": timestamp,
      "x-lovable-signature": invalidSignature ? "sha256=invalid" : `sha256=${digest}`,
    },
    body,
  });
}

async function post(request: Request) {
  const handlers = Route.options.server?.handlers;
  if (!handlers || typeof handlers === "function") {
    throw new Error("Auth email POST handler is missing");
  }
  const handler = handlers.POST;
  if (typeof handler !== "function") throw new Error("Auth email POST handler is missing");
  const response = await handler({ request } as Parameters<typeof handler>[0]);
  if (!(response instanceof Response)) throw new Error("Auth email handler returned no response");
  return response;
}

function captureSend() {
  sends = [];
  prepareRequests = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url === PREPARE_URL) {
      prepareRequests += 1;
      return new Response(null, { status: 204 });
    }
    if (url !== SEND_URL) throw new Error(`Unexpected email request: ${url}`);
    const body = typeof init?.body === "string" ? init.body : "{}";
    sends.push({
      url,
      idempotencyKey: new Headers(init?.headers).get("Idempotency-Key"),
      payload: JSON.parse(body) as Record<string, unknown>,
    });
    return Response.json({ id: "email-test", status: "queued" });
  }) as typeof fetch;
}

describe("sign-in email handler package integration", () => {
  beforeAll(() => {
    process.env["LOVABLE_API_KEY"] = TEST_API_KEY;
    process.env["LOVABLE_SEND_URL"] = SEND_URL;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sends = [];
    prepareRequests = 0;
  });

  afterAll(() => {
    if (originalApiKey === undefined) delete process.env["LOVABLE_API_KEY"];
    else process.env["LOVABLE_API_KEY"] = originalApiKey;
    if (originalSendUrl === undefined) delete process.env["LOVABLE_SEND_URL"];
    else process.env["LOVABLE_SEND_URL"] = originalSendUrl;
  });

  test("verifies, renders and sends every configured auth email without a live email service", async () => {
    for (const { actionType, subject } of AUTH_CASES) {
      captureSend();
      const response = await post(await signedRequest(actionType));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true, sent: true });
      expect(prepareRequests).toBe(1);
      expect(sends).toHaveLength(1);
      const send = sends[0];
      if (!send) throw new Error("Email send was not captured");
      expect(send.url).toBe(SEND_URL);
      expect(send.idempotencyKey).toBe(`run-${actionType}`);
      expect(send.payload).toMatchObject({
        run_id: `run-${actionType}`,
        to: "parent@example.test",
        from: "Layerly <noreply@layerly.online>",
        sender_domain: "notify.layerly.online",
        subject,
        purpose: "transactional",
        label: actionType,
      });
      expect(send.payload["html"]).toContain("Layerly");
      expect(send.payload["text"]).toContain("Layerly");
    }
  });

  test("rejects an invalid webhook signature before sending", async () => {
    captureSend();
    const response = await post(await signedRequest("magiclink", true));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Invalid webhook signature" });
    expect(prepareRequests).toBe(0);
    expect(sends).toHaveLength(0);
  });
});
