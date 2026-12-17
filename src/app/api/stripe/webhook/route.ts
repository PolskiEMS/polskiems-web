import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { getStripeClient } from "@/lib/stripe";
import { packageOrders } from "@/db/schema";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const stripe = getStripeClient();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return NextResponse.json({ ok: false }, { status: 503 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ ok: false }, { status: 400 });
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await req.text(), signature, secret);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
    return NextResponse.json({ ok: true });
  }
  const session = event.data.object as Stripe.Checkout.Session;
  if (session.payment_status !== "paid") return NextResponse.json({ ok: true });
  const orderId = Number(session.metadata?.orderId);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    const db = getDb();
    const [order] = await db.select().from(packageOrders).where(eq(packageOrders.id, orderId));
    if (!order || order.provider !== "stripe" || order.stripeSessionId !== session.id ||
        session.mode !== "payment" || session.currency?.toUpperCase() !== order.currency.toUpperCase() ||
        session.amount_total !== order.amountGross * 100 ||
        session.metadata?.packageType !== order.packageType ||
        session.metadata?.billingCycleMonths !== String(order.billingCycleMonths)) {
      console.error("Stripe payment reconciliation failed", orderId);
      return NextResponse.json({ ok: false }, { status: 409 });
    }
    // Payment confirmation never grants ownership or publishes a company.
    // Atomic conditional update makes duplicate deliveries harmless.
    await db.update(packageOrders).set({
      paymentStatus: "paid_pending_activation",
      paidAt: new Date().toISOString().slice(0, 19).replace("T", " "),
    }).where(and(eq(packageOrders.id, orderId), eq(packageOrders.paymentStatus, "pending_payment")));
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
