import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import RelatedContent from "@/components/RelatedContent";
import EventCategoryBadge from "@/components/economicCalendar/EventCategoryBadge";
import EventImportanceBadge from "@/components/economicCalendar/EventImportanceBadge";
import EventStatusBadge from "@/components/economicCalendar/EventStatusBadge";
import AutomationStatusBadge from "@/components/economicCalendar/AutomationStatusBadge";
import ImpactScoreBadge from "@/components/economicCalendar/ImpactScoreBadge";
import { MarketReactionActual } from "@/components/economicCalendar/MarketReactionSection";
import HistoricalContext from "@/components/economicCalendar/HistoricalContext";
import DataQualityFooter from "@/components/economicCalendar/DataQualityFooter";
import AffectedIndicators from "@/components/economicCalendar/AffectedIndicators";
import ExpectedMarketFocus from "@/components/economicCalendar/ExpectedMarketFocus";
import RelatedDashboardLink from "@/components/economicCalendar/RelatedDashboardLink";
import {
  getEventBySlug,
  getReleasedEventSlugs,
  getEventsBySeriesSlug,
  getEventsByCategory,
  type EventRecord,
} from "@/lib/economicCalendar/economicEventsRepo";
import { getEventCategoryRelatedContent, type RelatedGroup } from "@/lib/relatedContent";
import { formatEventDate } from "@/lib/economicCalendar/economicCalendarData";
import { calculateSurprise, SURPRISE_LABELS, SURPRISE_BADGE_CLASS } from "@/lib/economicCalendar/surpriseAnalysis";
import { getMarketReaction } from "@/lib/economicCalendar/marketReactionEngine";
import { getWhyItMatters } from "@/lib/economicCalendar/whyItMatters";
import { getMarketImpactScore } from "@/lib/economicCalendar/marketImpactScore";
import { computeNextExpectedRelease } from "@/lib/economicCalendar/releaseFrequency";
import { getAffectedIndicators, getRelatedDashboard } from "@/lib/economicCalendar/indicatorConnections";
import { getMarketFocus } from "@/lib/economicCalendar/marketFocus";
import { formatReleasedAgo, isWithinRetention } from "@/lib/economicCalendar/retentionConfig";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";
import { resultLabelEn, statusNoticeKey } from "@/lib/economicCalendar/eventStatusDisplay";
import { T } from "@/components/T";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const slugs = await getReleasedEventSlugs();
  return slugs.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event || event.status === "scheduled") return {};

  const url = `${SITE_URL}/economic-calendar/archive/${event.slug}`;
  // Status first: a cancelled row can keep its actual_value as evidence (e.g. a duplicate release withdrawn by the
  // 2026-12 release-calendar correction) and must still read as "Cancelled", never as a live result.
  const resultLabel = resultLabelEn(event);
  const title = `${event.title} — ${resultLabel} | Pakistan Economic Calendar Archive`;
  const description =
    event.status === "released"
      ? `${event.title}, ${formatEventDate(event.eventDate)}: actual ${event.actualValue ?? "—"}, forecast was ${event.forecastValue ?? "—"}, previous reading ${event.previousValue ?? "—"}.`
      : `${event.title}, ${formatEventDate(event.eventDate)}: ${resultLabel.toLowerCase()} — no figure was published for this calendar entry.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
    twitter: { card: "summary_large_image", title, description, images: SOCIAL_IMAGES },
  };
}

function buildRelatedGroups(event: EventRecord, sameSeries: EventRecord[], sameCategory: EventRecord[]): RelatedGroup[] {
  const groups = getEventCategoryRelatedContent(event.series.category);

  if (sameSeries.length > 0) {
    groups.push({
      heading: "Related Calendar Events",
      links: sameSeries.map((e) => ({
        href: `/economic-calendar/${e.status === "scheduled" ? "event" : "archive"}/${e.slug}`,
        label: `${formatEventDate(e.eventDate)} — ${resultLabelEn(e)}`,
      })),
    });
  }

  if (sameCategory.length > 0) {
    groups.push({
      heading: "Related Events",
      links: sameCategory.map((e) => ({ href: `/economic-calendar/event/${e.slug}`, label: e.title })),
    });
  }

  return groups;
}

function buildFaq(event: EventRecord) {
  return [
    {
      question: `What was the actual ${event.series.title} figure?`,
      answer:
        event.status === "released"
          ? `${event.actualValue ?? "Not recorded"}, released ${formatEventDate(event.eventDate)}. The forecast ahead of the release was ${event.forecastValue ?? "not available"}, against a previous reading of ${event.previousValue ?? "not available"}.`
          : `No figure was published for this calendar entry: it was ${event.status} (${formatEventDate(event.eventDate)}).`,
    },
    {
      question: `What is the ${event.series.title}?`,
      answer: event.series.description ?? event.description ?? `${event.series.title} is a recurring release on Pakistan's economic calendar.`,
    },
    {
      question: "Where does this data come from?",
      answer: event.series.sourceUrl ? `${event.series.sourceName}. Source: ${event.series.sourceUrl}` : `${event.series.sourceName}.`,
    },
  ];
}

export default async function ArchiveDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const event = await getEventBySlug(slug);
  // Still-scheduled events live at /economic-calendar/event/[slug] instead.
  if (!event || event.status === "scheduled") notFound();

  const [sameSeries, sameCategory] = await Promise.all([
    getEventsBySeriesSlug(event.series.slug, event.id),
    getEventsByCategory(event.series.category, event.series.slug),
  ]);

  const relatedGroups = buildRelatedGroups(event, sameSeries, sameCategory);
  const faq = buildFaq(event);
  const whyItMatters = getWhyItMatters(event.series.slug, event.series.category);
  const surprise = calculateSurprise(event.actualValue, event.forecastValue);
  const reaction = event.status === "released" ? getMarketReaction(event.series.slug, event.series.category, surprise.direction, event.actualValue, event.previousValue) : null;
  const reactionAccent = surprise.direction === "positive" ? "positive" : surprise.direction === "negative" ? "negative" : "neutral";
  const impactScore = getMarketImpactScore(event.series.slug, event.importance);
  const today = new Date();
  const nextExpectedRelease = computeNextExpectedRelease(
    event.series.cadence,
    sameSeries.map((e) => ({ eventDate: e.eventDate, status: e.status })),
    event.eventDate,
    today,
  );
  const affectedIndicators = getAffectedIndicators(event.series.slug);
  const marketFocus = getMarketFocus(event.series.slug, event.series.category);
  const relatedDashboard = getRelatedDashboard(event.series.slug);
  const stillWithinRetention = event.status === "released" && isWithinRetention(event.eventDate, today);
  const noticeKey = statusNoticeKey(event.status);

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Economic Calendar", item: `${SITE_URL}/economic-calendar` },
      { "@type": "ListItem", position: 3, name: "Historical Release Archive", item: `${SITE_URL}/economic-calendar/archive` },
      { "@type": "ListItem", position: 4, name: event.title, item: `${SITE_URL}/economic-calendar/archive/${event.slug}` },
    ],
  };

  return (
    <div className="flex min-h-screen w-full">
      <Sidebar />
      <main className="min-w-0 flex-1 px-6 py-8 sm:px-10 lg:px-16">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c") }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c") }} />

        <div className="mx-auto max-w-4xl">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-white/40 light:text-slate-400">
            <Link href="/overview" className="hover:text-white light:hover:text-slate-900">Home</Link>
            <span aria-hidden="true">/</span>
            <Link href="/economic-calendar" className="hover:text-white light:hover:text-slate-900">Economic Calendar</Link>
            <span aria-hidden="true">/</span>
            <Link href="/economic-calendar/archive" className="hover:text-white light:hover:text-slate-900">Archive</Link>
            <span aria-hidden="true">/</span>
            <span className="truncate text-white/60 light:text-slate-600">{event.title}</span>
          </nav>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <EventCategoryBadge category={event.series.category} />
            <EventImportanceBadge importance={event.importance} />
            <ImpactScoreBadge score={impactScore} />
            <EventStatusBadge status={event.status} />
            <AutomationStatusBadge tier={event.series.automationTier} />
            {stillWithinRetention && (
              <span className="rounded-full border border-neon-blue/20 bg-neon-blue/5 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-neon-blue">
                {formatReleasedAgo(event.eventDate, today)}
              </span>
            )}
          </div>

          <h1 className="mt-4 text-3xl font-bold tracking-tight text-white light:text-slate-900 sm:text-4xl">{event.title}</h1>
          <p className="mt-2 text-sm font-medium text-white/50 light:text-slate-500">
            {event.status === "released" ? "Released" : <T tKey="calendar.scheduledFor" />} {formatEventDate(event.eventDate)}
          </p>
          <p className="mt-3 max-w-2xl text-sm text-white/60 light:text-slate-500 sm:text-base">{event.description ?? event.series.description}</p>

          {noticeKey && (
            <p
              role="note"
              dir="auto"
              className={`mt-4 max-w-2xl rounded-lg border px-4 py-3 text-sm ${event.status === "cancelled" ? "border-rose-400/30 bg-rose-400/10 text-rose-300 light:text-rose-700" : "border-amber-400/30 bg-amber-400/10 text-amber-300 light:text-amber-700"}`}
            >
              <T tKey={noticeKey} />
            </p>
          )}

          {relatedDashboard && <RelatedDashboardLink label={relatedDashboard.label} href={relatedDashboard.href} />}

          <section className="glass-card mt-8 grid grid-cols-3 gap-4 p-6 sm:p-8">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] uppercase tracking-wide text-white/35 light:text-slate-400">Previous</span>
              <span className="text-lg font-semibold text-white/70 light:text-slate-600">{event.previousValue ?? "—"}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] uppercase tracking-wide text-white/35 light:text-slate-400">Forecast</span>
              <span className="text-lg font-semibold text-white/70 light:text-slate-600">{event.forecastValue ?? "—"}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] uppercase tracking-wide text-white/35 light:text-slate-400">Actual</span>
              {event.status === "released" ? (
                <span className="text-lg font-bold text-neon-blue">{event.actualValue ?? "Pending"}</span>
              ) : (
                <span className="text-base font-semibold text-white/50 light:text-slate-500"><T tKey="calendar.notPublished" /></span>
              )}
            </div>
          </section>

          {surprise.direction !== "unavailable" && (
            <section className={`glass-card mt-6 flex flex-wrap items-center justify-between gap-3 p-5 ${stillWithinRetention ? "border-neon-blue/30" : ""}`}>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-white/40 light:text-slate-500">Surprise Analysis</p>
                <p className="mt-1 text-sm text-white/70 light:text-slate-600">
                  Actual {event.actualValue} vs forecast {event.forecastValue}
                  {surprise.deltaLabel && <> — surprise of <span className="font-semibold text-white light:text-slate-900">{surprise.deltaLabel}</span></>}
                </p>
              </div>
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${SURPRISE_BADGE_CLASS[surprise.direction]}`}>
                {SURPRISE_LABELS[surprise.direction]}
              </span>
            </section>
          )}

          <section className="glass-card mt-6 p-6 sm:p-8">
            <h2 className="text-xl font-semibold text-white light:text-slate-900">Why It Matters</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/65 light:text-slate-600">{whyItMatters}</p>
          </section>

          <MarketReactionActual reaction={reaction} accent={reactionAccent} />

          <ExpectedMarketFocus points={marketFocus} />

          <AffectedIndicators indicators={affectedIndicators} />

          <HistoricalContext events={sameSeries} />

          <section className="glass-card mt-6 p-6 sm:p-8">
            <h2 className="text-xl font-semibold text-white light:text-slate-900">Frequently Asked Questions</h2>
            <div className="mt-4 space-y-5">
              {faq.map((item, i) => (
                <details key={i} className="group">
                  <summary className="text-sm font-semibold text-white/85 light:text-slate-800 flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-90"><path d="M3 1.5L7 5L3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    {item.question}
                  </summary>
                  <p className="mt-1.5 text-sm leading-relaxed text-white/60 light:text-slate-600 ps-[18px]">{item.answer}</p>
                </details>
              ))}
            </div>
          </section>

          <DataQualityFooter event={event} nextExpectedRelease={nextExpectedRelease} />

          <RelatedContent groups={relatedGroups} />

          <div className="mt-10 mb-4 text-center">
            <Link
              href="/economic-calendar/archive"
              className="inline-flex items-center gap-2 rounded-lg bg-neon-blue/10 border border-neon-blue/20 px-5 py-2.5 text-sm font-medium text-neon-blue transition-colors hover:bg-neon-blue/20"
            >
              View the full Release Archive →
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
