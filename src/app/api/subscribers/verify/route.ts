import { NextResponse } from "next/server";
import { confirmSubscription, isVerificationCode } from "@/lib/notifications/subscribers";
import { renderConfirmationPage, type ConfirmationPageOptions } from "@/lib/notifications/confirmationPage";
import { clientIp } from "@/lib/notifications/clientIp";
import { SITE_URL } from "@/lib/seoConfig";

const CALENDAR_URL = `${SITE_URL}/economic-calendar`;
const ROUTE_PATH = "/api/subscribers/verify";

// What a fresh subscriber will actually receive — kept in sync with
// SubscriptionSection.tsx's own TRACKED_EVENTS list by hand; both are
// short, human-curated lists of the calendar's real series, not generated
// from a shared constant, since this one is intentionally abbreviated
// ("and other important official releases") while the marketing page
// lists every series in full.
const ALERT_FEATURES = [
  "Monetary Policy Decisions",
  "CPI Inflation",
  "SPI Weekly Inflation",
  "Foreign Exchange Reserves",
  "Treasury Bill Auctions",
  "Current Account",
  "Worker Remittances",
  "Trade Balance",
  "And other important official releases",
];

function page(status: number, options: ConfirmationPageOptions, headers: Record<string, string> = {}) {
  return new NextResponse(renderConfirmationPage(options), {
    status,
    // The address of this page carries the confirmation code: keep it out of caches, referrers and search engines.
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex", ...headers },
  });
}

const toCalendar = { buttonLabel: "Go to Economic Calendar", buttonHref: CALENDAR_URL };

const invalidPage = () =>
  page(400, {
    icon: "⚠️",
    title: "Link Expired or Invalid",
    message: "This link has expired or has already been used. If you already confirmed, there is nothing more to do. Otherwise, request a new link from the Economic Calendar page.",
    success: false,
    ...toCalendar,
  });

// The link in the confirmation e-mail. Opening it only SHOWS a button: mail scanners and link previews open links, and must not subscribe anyone. It reads
// nothing from the database, so it says nothing about the address.
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token");

  if (!token) {
    return page(400, { icon: "⚠️", title: "Invalid Link", message: "This verification link is missing its token.", success: false, ...toCalendar });
  }
  if (!isVerificationCode(token)) return invalidPage();

  return page(200, {
    icon: "✉️",
    title: "Confirm Your Subscription",
    message: "Press the button to receive official Pakistan economic release alerts at the address this link was sent to. If you didn't ask for this, close this page and nothing will change.",
    success: true,
    form: { action: ROUTE_PATH, token, submitLabel: "Confirm subscription" },
  });
}

// The button on that page. This is the only step that subscribes an address.
export async function POST(request: Request) {
  let token = "";
  try {
    const value = (await request.formData()).get("token");
    if (typeof value === "string") token = value;
  } catch {
    // not a form submission: treated as a missing code
  }

  const result = await confirmSubscription(token, clientIp(request));

  if (result.outcome === "invalid") return invalidPage();
  if (result.outcome === "rate_limited") {
    return page(
      429,
      { icon: "⏳", title: "Too Many Attempts", message: "Please wait a few minutes, then open the link in your e-mail again.", success: false },
      result.retryAfterSeconds ? { "Retry-After": String(result.retryAfterSeconds) } : {},
    );
  }
  if (result.outcome === "error") {
    return page(503, { icon: "⚠️", title: "Something Went Wrong", message: "Your subscription was not confirmed. Please open the link in your e-mail again in a few minutes.", success: false });
  }

  return page(200, {
    icon: "✅",
    title: "Subscription Confirmed",
    subtitle: "Welcome to Pakistan Economic Intelligence Alerts",
    message: "You'll now receive official Pakistan economic releases as soon as they're published, including major market-moving events such as:",
    features: ALERT_FEATURES,
    success: true,
    buttonLabel: "View Economic Calendar",
    buttonHref: CALENDAR_URL,
    secondaryButtonLabel: "Manage Subscription",
    secondaryButtonHref: result.unsubscribeToken ? `${SITE_URL}/subscriptions/manage?token=${result.unsubscribeToken}` : `${SITE_URL}/subscriptions/manage`,
  });
}
