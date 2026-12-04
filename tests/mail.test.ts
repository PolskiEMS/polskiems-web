import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { sendInquiryEmail, sendMonthlyReportEmail } from "../src/lib/mail.ts";

const companyEmail = "producer@example.net";
const companyName = "Test producer";
const inquiry = {
  companyEmail,
  companyName,
  customerName: "Test buyer",
  customerEmail: "buyer@example.net",
  serviceType: "SMT",
  hasDocumentation: false,
  message: "Synthetic request",
};
const report = { companyEmail, companyName, periodLabel: "2026-10", pdfBase64: "cGRm" };

function setup(t: TestContext, from?: string) {
  const previous = { key: process.env.RESEND_API_KEY, from: process.env.RESEND_FROM_EMAIL };
  process.env.RESEND_API_KEY = "re_test";
  if (from === undefined) delete process.env.RESEND_FROM_EMAIL;
  else process.env.RESEND_FROM_EMAIL = from;
  t.after(() => {
    if (previous.key === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previous.key;
    if (previous.from === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = previous.from;
  });
}

const verifiedSender = "PolskiEMS <quotes@mail.example.com>";
const reject403 = () =>
  Response.json({ name: "validation_error", message: "Domain not verified" }, { status: 403 });

test("RFQ and report fail before reaching Resend when sender is not configured", async (t) => {
  setup(t);
  const transport = t.mock.method(globalThis, "fetch", reject403);
  await assert.rejects(() => sendInquiryEmail(inquiry), /Brak RESEND_FROM_EMAIL/);
  await assert.rejects(() => sendMonthlyReportEmail(report), /Brak RESEND_FROM_EMAIL/);
  assert.equal(transport.mock.callCount(), 0);
});

test("test-domain sender is rejected before contacting Resend", async (t) => {
  setup(t, "PolskiEMS <onboarding@resend.dev>");
  const transport = t.mock.method(globalThis, "fetch", reject403);
  await assert.rejects(() => sendInquiryEmail(inquiry), /testowej domeny resend.dev/);
  assert.equal(transport.mock.callCount(), 0);
});

test("RFQ and report expose errors returned by Resend instead of resolving", async (t) => {
  setup(t, verifiedSender);
  const transport = t.mock.method(globalThis, "fetch", reject403);
  await assert.rejects(() => sendInquiryEmail(inquiry), /validation_error.*Domain not verified/);
  await assert.rejects(() => sendMonthlyReportEmail(report), /validation_error.*Domain not verified/);
  assert.equal(transport.mock.callCount(), 2);
});

test("a successful HTTP response without an ID is not treated as an accepted message", async (t) => {
  setup(t, verifiedSender);
  t.mock.method(globalThis, "fetch", () => Response.json({}));
  await assert.rejects(() => sendInquiryEmail(inquiry), /nie zwrócił identyfikatora/);
});

test("RFQ and report use configured sender and resolve when Resend accepts them", async (t) => {
  setup(t, verifiedSender);
  const envelopes: { from: string; to: string }[] = [];
  t.mock.method(globalThis, "fetch", (_input: unknown, init?: RequestInit) => {
    envelopes.push(JSON.parse(String(init?.body)));
    return Response.json({ id: "synthetic-provider-id" });
  });
  assert.equal((await sendInquiryEmail(inquiry)).id, "synthetic-provider-id");
  assert.equal((await sendMonthlyReportEmail(report)).id, "synthetic-provider-id");
  assert.equal(envelopes.length, 2);
  assert.ok(envelopes.every(({from, to}) => from === verifiedSender && to === companyEmail));
});
