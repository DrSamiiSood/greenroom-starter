import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  FileWarning,
  ArrowRight,
  Check,
  AlertTriangle,
  Mail,
  Pencil,
  XCircle,
  Wallet,
  TrendingUp,
} from "lucide-react";
import { getShowById } from "@/lib/queries";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  Field,
} from "@/components/ui/card";
import { StatusBadge, DealTypeBadge, PlainBadge } from "@/components/ui/badge";
import { calculateSettlement } from "@/lib/dealMath";
import {
  formatMoney,
  formatShowDateFull,
} from "@/lib/format";
import type { Settlement, Recoup, Deal } from "@/db/schema";
import { Logomark } from "@/components/brand/logo";

// Phrases that indicate the artist team affirmatively signed off.
// Matched case-insensitively against signoffText.
const POSITIVE_SIGNOFF_PATTERNS = [
  /\blooks\s+good\b/i,
  /\blooks\s+fine\b/i,
  /\ball\s+good\b/i,
  /\bgood\s+to\s+go\b/i,
  /\bapproved\b/i,
  /\bconfirmed\b/i,
  /^\s*ok[ay]?\s*[.!—–-]?/i, // "OK", "Okay", "OK." at start of text
];

function hasPositiveSignoff(signoffText: string | null | undefined): boolean {
  if (!signoffText) return false;
  return POSITIVE_SIGNOFF_PATTERNS.some((re) => re.test(signoffText));
}

const RECOUP_LABELS: Record<Recoup["category"], string> = {
  marketing: "Marketing",
  hospitality_overage: "Hospitality overage",
  production_overage: "Production overage",
  prior_advance: "Prior advance",
  damages: "Damages",
  other: "Other",
};

export default async function SettlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await getShowById(id);
  if (!data) notFound();

  const { show, artist, deal, ticketSales, expenses, settlement, recoups } =
    data;

  if (!deal) {
    return (
      <div className="px-12 py-10 max-w-4xl">
        <BackLink showId={show.id} />
        <div className="text-[13px] text-ink-400">
          No deal entered for this show. Settlement can&apos;t run yet.
        </div>
      </div>
    );
  }

  const calc = calculateSettlement({
    deal,
    ticketSales,
    expenses,
    venueCapacity: data.venue?.capacity ?? undefined,
  });
  const grossSoFar = ticketSales.reduce((sum, t) => sum + t.gross, 0);
  const totalFees = ticketSales.reduce((sum, t) => sum + t.fees, 0);
  const totalExpenses = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);

  const disputedRecoups = recoups.filter((r) => r.status === "disputed");
  const isDisputed = settlement?.status === "disputed" || settlement?.status === "revised" || !!settlement?.disputedAt;
  const disputedRecoupValue = disputedRecoups.reduce((s, r) => s + r.amount, 0);

  // Flag: settlement is 'disputed' but the signoff text is positive ("Looks good", etc.)
  // This is the pattern confirmed in the DB: TM signs off at 2am, agent disputes next morning.
  const signoffContradiction =
    settlement?.status === "disputed" &&
    hasPositiveSignoff(settlement.signoffText);

  return (
    <div className={`px-12 py-10 max-w-7xl ${isDisputed ? "bg-gradient-to-b from-rose-50/30 via-canvas to-canvas" : ""}`}>
      <BackLink showId={show.id} />

      <div className="mb-20">
        <div className="flex items-center gap-1.5 mb-4">
          <StatusBadge status={show.status} />
          <DealTypeBadge type={deal.dealType} />
          {settlement?.status === "disputed" && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-medium ring-1 ring-inset bg-rose-50 text-rose-800 ring-rose-200/80">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
              </span>
              Disputed
            </span>
          )}
          {settlement?.status === "voided" && (
            <PlainBadge variant="default">Voided</PlainBadge>
          )}
        </div>
        <h1 className="font-display text-[48px] font-medium text-ink-900 leading-[1.05]" style={{ letterSpacing: "-0.02em", fontOpticalSizing: "auto" }}>
          Settlement · {artist?.name}
        </h1>
        <div className="text-[14px] text-ink-400 mt-3">
          {formatShowDateFull(show.date)}
        </div>
      </div>

      {/* Contradiction flag: signed off with positive language but status is disputed */}
      {signoffContradiction && (
        <div className="mb-6 rounded-lg border-2 border-rose-300/80 bg-rose-50/60 p-5">
          <div className="flex gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-700 mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-[13.5px] font-semibold text-rose-900">
                Sign-off contradiction detected
              </div>
              <p className="text-[12.5px] text-rose-800 mt-1.5 leading-relaxed">
                This settlement is marked <strong>Disputed</strong>, but the recorded sign-off text
                is positive — suggesting the tour manager approved at the table, and the dispute
                was raised afterward (likely by the agent or manager reviewing the statement the
                next morning).
              </p>
              {settlement?.signoffText && (
                <div className="mt-3 rounded-md bg-white/70 ring-1 ring-rose-200/60 px-3.5 py-2.5">
                  <div className="eyebrow text-[9.5px] text-rose-600 mb-1">Recorded sign-off</div>
                  <div className="text-[12.5px] text-ink-800 leading-relaxed italic">
                    &ldquo;{settlement.signoffText}&rdquo;
                  </div>
                </div>
              )}
              <p className="text-[11.5px] text-rose-700 mt-3 leading-relaxed">
                This is a known pattern: tour managers sign off at 2am to unblock load-out, then
                agents dispute on the morning review. The sign-off record does <em>not</em> mean
                the dispute is invalid — it means the dispute originated post-signature.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Disputed callout */}
      {isDisputed && disputedRecoupValue > 0 && (
        <div className="mb-8 rounded-lg border border-rose-200/60 bg-rose-50/40 p-5 flex gap-3">
          <AlertTriangle className="h-4 w-4 text-rose-700 mt-0.5 shrink-0" />
          <div>
            <div className="text-[13px] font-semibold text-rose-800">
              {disputedRecoups.length} recoup{disputedRecoups.length === 1 ? "" : "s"} in dispute · {formatMoney(disputedRecoupValue)} contested
            </div>
            <p className="text-[12.5px] text-ink-600 mt-1 leading-relaxed">
              The artist team has flagged recoup line items. This settlement cannot be finalized until the dispute is resolved.
            </p>
          </div>
        </div>
      )}

      {settlement && (
        <LifecycleBar settlement={settlement} disputedRecoups={disputedRecoups.length} />
      )}

      <div className="space-y-6 mt-6">
        {!calc.supported ? (
          <UnsupportedDeal
            dealType={calc.dealType}
            deal={deal}
            existingSettlement={settlement}
            grossSoFar={grossSoFar}
            totalFees={totalFees}
            totalExpenses={totalExpenses}
            ticketCount={ticketSales.reduce((s, t) => s + (t.qty ?? 0), 0)}
            expenseRowCount={expenses.length}
          />
        ) : (
          <SupportedSettlement calc={calc} existingSettlement={settlement} />
        )}

        {recoups.length > 0 && <RecoupsSection recoups={recoups} />}

        {/* Structured signoff: deal terms + math side-by-side so TM can verify before signing */}
        {settlement && (
          <StructuredSignoffSection
            deal={deal}
            settlement={settlement}
            grossSoFar={grossSoFar}
            totalFees={totalFees}
            totalExpenses={totalExpenses}
            totalToArtist={
              calc.supported ? calc.totalToArtist : (settlement.totalToArtist ?? null)
            }
            calcSteps={calc.supported ? calc.steps : []}
            isContradicted={signoffContradiction}
          />
        )}

        {/* Legacy freetext signoff — kept for records that pre-date the structured flow */}
        {settlement && (settlement.signoffText || settlement.notes) && (
          <SignoffSection settlement={settlement} isContradicted={signoffContradiction} />
        )}
      </div>

      <div className="mt-16 pt-10 border-t border-ink-200/60">
        <div className="flex gap-4 items-start max-w-3xl">
          <Logomark size={40} className="shrink-0" />
          <div>
            <h2 className="font-display text-[20px] font-medium text-ink-900 mb-2" style={{ letterSpacing: "-0.02em" }}>
              You&apos;re looking at the seam this case study is about.
            </h2>
            <p className="text-[13px] text-ink-500 leading-relaxed">
              Greenroom&apos;s in-app settlement tool was built early in the
              company&apos;s history, when most deals were flat guarantees.
              About 18% of customers actively use it; the other 82% — including
              most of the larger venues — default to spreadsheets. The CEO has
              flagged this as the company&apos;s biggest craft gap.{" "}
              <Link
                href="/context"
                className="text-brand-700 font-medium hover:text-brand-800 hover:underline inline-flex items-center gap-0.5"
              >
                Where to start <ArrowRight className="h-3 w-3" />
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function BackLink({ showId }: { showId: string }) {
  return (
    <Link
      href={`/shows/${showId}`}
      className="inline-flex items-center gap-1 text-[12px] text-ink-400 hover:text-ink-900 mb-8 transition-colors"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Back to show
    </Link>
  );
}

type Stage = {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  timestamp?: Date | null;
};

function LifecycleBar({
  settlement,
  disputedRecoups,
}: {
  settlement: Settlement;
  disputedRecoups: number;
}) {
  if (settlement.status === "voided") {
    return (
      <div className="rounded-lg border border-ink-200/80 bg-white px-5 py-4 flex items-center gap-3">
        <XCircle className="h-4 w-4 text-ink-400" />
        <div>
          <div className="text-[13px] font-medium text-ink-900">
            Settlement voided
          </div>
          <div className="text-[11.5px] text-ink-400 mt-0.5">
            The show was cancelled or the settlement was scrapped.
          </div>
        </div>
      </div>
    );
  }

  const stages: Stage[] = [
    {
      key: "draft",
      label: "Drafted",
      icon: Pencil,
      timestamp: settlement.draftedAt,
    },
    {
      key: "submitted",
      label: "Submitted",
      icon: Mail,
      timestamp: settlement.submittedAt,
    },
    {
      key: "review",
      label: "Reviewed",
      icon: TrendingUp,
      timestamp: settlement.reviewStartedAt,
    },
    {
      key: "signed",
      label: settlement.disputedAt ? "Finalized" : "Signed",
      icon: Check,
      timestamp: settlement.finalizedAt ?? settlement.signedAt,
    },
    {
      key: "paid",
      label: "Paid",
      icon: Wallet,
      timestamp: settlement.paidAt,
    },
  ];

  const currentIndex = (() => {
    switch (settlement.status) {
      case "draft":
        return 0;
      case "submitted":
        return 1;
      case "in_review":
        return 2;
      case "disputed":
      case "signed":
      case "revised":
      case "finalized":
        return 3;
      case "paid":
        return 4;
      default:
        return 0;
    }
  })();

  const isDisputed =
    settlement.status === "disputed" ||
    settlement.status === "revised" ||
    !!settlement.disputedAt;

  return (
    <Card>
      <CardContent className="py-5">
        <div className="flex items-center justify-between mb-4">
          <div className="eyebrow text-[10px] text-ink-400">
            Settlement lifecycle
          </div>
          {isDisputed && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-700">
              <AlertTriangle className="h-3 w-3" />
              {settlement.status === "disputed"
                ? "In dispute"
                : settlement.status === "revised"
                  ? "Revision sent"
                  : "Resolved after dispute"}
              {disputedRecoups > 0 && (
                <span className="text-rose-600">
                  · {disputedRecoups} disputed recoup
                  {disputedRecoups === 1 ? "" : "s"}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-5 gap-1 relative">
          <div className="absolute top-3.5 left-[10%] right-[10%] h-px bg-ink-200/60" />

          {stages.map((stage, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isFuture = i > currentIndex;
            const Icon = stage.icon;

            const stageDot = (() => {
              if (isComplete) {
                return "bg-brand-700 ring-brand-700 text-white";
              }
              if (isCurrent) {
                return isDisputed
                  ? "bg-rose-50 ring-rose-500 text-rose-700"
                  : "bg-brand-50 ring-brand-700 text-brand-700";
              }
              return "bg-white ring-ink-200/80 text-ink-300";
            })();

            return (
              <div
                key={stage.key}
                className="flex flex-col items-center text-center"
              >
                <div
                  className={`relative z-10 w-7 h-7 rounded-full ring-2 flex items-center justify-center ${stageDot}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div
                  className={`mt-2.5 text-[11px] font-medium leading-tight ${
                    isFuture ? "text-ink-300" : "text-ink-900"
                  }`}
                >
                  {stage.label}
                </div>
                <div className="text-[10px] text-ink-400 mt-0.5 font-mono tabular leading-tight min-h-[12px]">
                  {stage.timestamp
                    ? new Date(stage.timestamp).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })
                    : ""}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function UnsupportedDeal({
  dealType,
  deal,
  existingSettlement,
  grossSoFar,
  totalFees,
  totalExpenses,
  ticketCount,
  expenseRowCount,
}: {
  dealType: string;
  deal: NonNullable<Awaited<ReturnType<typeof getShowById>>>["deal"];
  existingSettlement: NonNullable<
    Awaited<ReturnType<typeof getShowById>>
  >["settlement"];
  grossSoFar: number;
  totalFees: number;
  totalExpenses: number;
  ticketCount: number;
  expenseRowCount: number;
}) {
  const friendly: Record<string, string> = {
    flat: "flat guarantee",
    percentage_of_gross: "percentage of gross",
    percentage_of_net: "percentage of net",
    vs: "vs deal",
    door: "door deal",
  };

  return (
    <>
      <Card accent="amber">
        <CardContent className="py-12 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 ring-1 ring-amber-200/80 mb-5">
            <FileWarning className="h-5 w-5 text-amber-700" />
          </div>
          <h2 className="font-display text-[22px] font-medium text-ink-900 mb-2" style={{ letterSpacing: "-0.02em" }}>
            The in-app tool can&apos;t settle a {friendly[dealType] ?? dealType} yet.
          </h2>
          <p className="text-[13px] text-ink-500 max-w-md mx-auto leading-relaxed">
            Mariana would do this on a Google Sheet at 2am tonight. The inputs
            are below — but the math doesn&apos;t happen here.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>What the system has</CardTitle>
            <CardDescription>
              The inputs Mariana would pull together to settle this show.
              They&apos;re here — but disconnected from the deal terms.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <Field
              label="Gross box office"
              mono
              value={formatMoney(grossSoFar)}
            />
            <Field label="Fees" mono value={formatMoney(totalFees)} />
            <Field
              label="Net box office"
              mono
              value={formatMoney(grossSoFar - totalFees)}
            />
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-5">
            <Field label="Tickets sold" mono value={String(ticketCount)} />
            <Field
              label="Expenses (line items)"
              mono
              value={String(expenseRowCount)}
            />
            <Field
              label="Expenses (passed through)"
              mono
              value={formatMoney(totalExpenses)}
            />
          </div>

          {deal?.dealNotesFreetext && (
            <div className="mt-6">
              <div className="eyebrow text-[10px] text-ink-500 mb-2">
                Deal notes (free text — what Mariana actually trusts)
              </div>
              <div className="text-[12.5px] text-ink-800 bg-canvas-soft rounded-lg p-4 ring-1 ring-ink-200/60 leading-relaxed">
                {deal.dealNotesFreetext}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {existingSettlement?.totalToArtist != null && (
        <Card
          accent={existingSettlement.status === "disputed" ? "rose" : "brand"}
        >
          <CardHeader>
            <div>
              <CardTitle>Actually settled (off-platform)</CardTitle>
              <CardDescription>
                Mariana ran this in a spreadsheet. Here&apos;s the result that
                was logged back into Greenroom afterward.
              </CardDescription>
            </div>
            {existingSettlement.status === "disputed" ? (
              <PlainBadge variant="rose">Disputed</PlainBadge>
            ) : (
              <PlainBadge variant="brand">Signed</PlainBadge>
            )}
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline justify-between py-2">
              <span className="text-[13px] text-ink-600">Total to artist</span>
              <span className="text-[32px] font-mono tabular font-semibold text-ink-900" style={{ letterSpacing: "-0.02em" }}>
                {formatMoney(existingSettlement.totalToArtist)}
              </span>
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function SupportedSettlement({
  calc,
  existingSettlement,
}: {
  calc: Extract<
    ReturnType<typeof calculateSettlement>,
    { supported: true }
  >;
  existingSettlement: NonNullable<
    Awaited<ReturnType<typeof getShowById>>
  >["settlement"];
}) {
  return (
    <>
      {/* Hero number */}
      <div className="text-center py-10 mb-2">
        <div className="eyebrow text-[10px] text-ink-400 mb-3">Total to artist</div>
        <div
          className="text-[72px] font-mono tabular font-bold text-ink-900 leading-none"
          style={{ letterSpacing: "-0.03em" }}
        >
          {formatMoney(calc.totalToArtist)}
        </div>
        {existingSettlement && (
          <div className="mt-3">
            {existingSettlement.status === "paid" ? (
              <PlainBadge variant="brand">Paid</PlainBadge>
            ) : existingSettlement.status === "signed" ||
              existingSettlement.status === "finalized" ? (
              <PlainBadge variant="brand">Signed</PlainBadge>
            ) : existingSettlement.status === "disputed" ? (
              <PlainBadge variant="rose">Disputed</PlainBadge>
            ) : null}
          </div>
        )}
        {existingSettlement?.totalToArtist != null &&
          existingSettlement.totalToArtist !== calc.totalToArtist && (
          <div className="text-[12px] text-ink-400 mt-2">
            Originally settled at{" "}
            <span className="font-mono tabular text-ink-600">
              {formatMoney(existingSettlement.totalToArtist)}
            </span>
          </div>
        )}
      </div>

      {/* Worksheet breakdown */}
      <Card accent="brand">
        <CardHeader>
          <div>
            <CardTitle>Settlement worksheet</CardTitle>
            <CardDescription className="font-mono">
              {calc.finalFormula}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y divide-ink-100/80">
          <Row
            label="Gross box office"
            value={formatMoney(calc.grossBoxOffice)}
          />
          <Row label="Net box office" value={formatMoney(calc.netBoxOffice)} />
          <Row
            label="Total expenses (passed through)"
            value={formatMoney(calc.totalExpenses)}
          />
          <div className="pt-3" />
          {calc.steps.map((step, i) => (
            <Row
              key={i}
              label={step.label}
              value={formatMoney(step.value)}
              note={step.note}
            />
          ))}
          <div className="pt-3" />
          <div className="flex items-baseline justify-between py-3 font-semibold">
            <span className="text-[13px] text-ink-900">Total to artist</span>
            <span className="text-[18px] font-mono tabular text-ink-900">
              {formatMoney(calc.totalToArtist)}
            </span>
          </div>
        </CardContent>
      </Card>

      {calc.bonusesNotTriggered.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Bonuses not triggered</CardTitle>
            <CardDescription>
              Structured bonuses on this deal that didn&apos;t hit. Shown for
              transparency — useful when the agent asks &quot;what about that
              gross threshold bonus?&quot;
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-ink-100/80">
            {calc.bonusesNotTriggered.map((b, i) => (
              <div
                key={i}
                className="py-3 flex items-baseline justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-[13px] text-ink-600">{b.label}</div>
                  <div className="text-[11.5px] text-ink-400 mt-0.5">
                    {b.reason}
                  </div>
                </div>
                <div className="text-[12.5px] text-ink-300 font-mono tabular line-through">
                  {formatMoney(b.amount)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
}

function RecoupsSection({ recoups }: { recoups: Recoup[] }) {
  const total = recoups.reduce((s, r) => s + r.amount, 0);
  const disputedTotal = recoups
    .filter((r) => r.status === "disputed")
    .reduce((s, r) => s + r.amount, 0);
  const hasDisputed = disputedTotal > 0;

  return (
    <Card accent={hasDisputed ? "rose" : undefined}>
      <CardHeader>
        <div>
          <CardTitle>Recoups</CardTitle>
          <CardDescription>
            Venue costs taken off the top before artist payment. Often the
            disputed line items in a settlement.
          </CardDescription>
        </div>
        <PlainBadge variant={hasDisputed ? "rose" : "default"}>
          {formatMoney(total)} total
        </PlainBadge>
      </CardHeader>
      <CardContent className="divide-y divide-ink-100/80">
        {recoups.map((r) => (
          <div
            key={r.id}
            className="py-3.5 grid grid-cols-[1fr_auto_auto] items-center gap-3"
          >
            <div className="min-w-0">
              <div className="text-[13px] text-ink-900 leading-tight">
                {r.label}
              </div>
              <div className="text-[11.5px] text-ink-400 mt-0.5">
                {RECOUP_LABELS[r.category]}
              </div>
            </div>
            <div>
              {r.status === "disputed" ? (
                <PlainBadge variant="rose">Disputed</PlainBadge>
              ) : r.status === "withdrawn" ? (
                <PlainBadge variant="default">Withdrawn</PlainBadge>
              ) : (
                <PlainBadge variant="brand">Agreed</PlainBadge>
              )}
            </div>
            <div className="text-[13.5px] font-mono tabular text-ink-900 text-right min-w-[80px]">
              {formatMoney(r.amount)}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

type CalcStep = { label: string; value: number; note?: string };

function StructuredSignoffSection({
  deal,
  settlement,
  grossSoFar,
  totalFees,
  totalExpenses,
  totalToArtist,
  calcSteps,
  isContradicted,
}: {
  deal: Deal;
  settlement: Settlement;
  grossSoFar: number;
  totalFees: number;
  totalExpenses: number;
  totalToArtist: number | null;
  calcSteps: CalcStep[];
  isContradicted: boolean;
}) {
  const hasParsedScope = deal.marketingRecoupScope != null;
  const scopeLabel =
    deal.marketingRecoupScope === "inside_cap"
      ? "Inside expense cap"
      : deal.marketingRecoupScope === "outside_cap"
        ? "Outside cap (deducted from gross)"
        : null;

  const termRows: { label: string; value: string; note?: string; flagged?: boolean }[] = [];

  if (deal.guaranteeAmount != null) {
    termRows.push({ label: "Guarantee", value: formatMoney(deal.guaranteeAmount) });
  }
  if (deal.percentage != null) {
    termRows.push({
      label: "Percentage",
      value: `${(deal.percentage * 100).toFixed(0)}%${deal.percentageBasis ? ` of ${deal.percentageBasis}` : ""}`,
    });
  }
  if (deal.expenseCap != null) {
    termRows.push({ label: "Expense cap", value: formatMoney(deal.expenseCap) });
  }
  if (deal.hospitalityCap != null) {
    termRows.push({ label: "Hospitality cap", value: formatMoney(deal.hospitalityCap) });
  }
  if (deal.marketingRecoupAmount != null) {
    termRows.push({
      label: "Marketing recoup",
      value: formatMoney(deal.marketingRecoupAmount),
      note: scopeLabel ?? "Scope not yet clarified",
      flagged: !hasParsedScope,
    });
  }

  return (
    <Card accent={isContradicted ? "rose" : "brand"}>
      <CardHeader>
        <div>
          <CardTitle>Structured sign-off review</CardTitle>
          <CardDescription>
            Deal terms and settlement math side-by-side. Review each line before signing.
          </CardDescription>
        </div>
        <DealTypeBadge type={deal.dealType} />
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Deal terms grid */}
        {termRows.length > 0 && (
          <div>
            <div className="eyebrow text-[10px] text-ink-400 mb-3">Agreed deal terms</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">
              {termRows.map((row) => (
                <div key={row.label}>
                  <div className="eyebrow text-[10px] text-ink-400 mb-0.5">{row.label}</div>
                  <div className={`text-[13px] font-mono tabular ${row.flagged ? "text-amber-700" : "text-ink-900"}`}>
                    {row.value}
                  </div>
                  {row.note && (
                    <div className={`text-[11px] mt-0.5 leading-snug ${row.flagged ? "text-amber-600 font-medium" : "text-ink-400"}`}>
                      {row.note}
                      {row.flagged && " — use “Parse Deal Terms” to clarify"}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {deal.parsedTermsAt && (
              <div className="text-[11px] text-ink-400 mt-3">
                Terms parsed from notes on{" "}
                {new Date(deal.parsedTermsAt as Date).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </div>
            )}
          </div>
        )}

        {/* Settlement math */}
        <div>
          <div className="eyebrow text-[10px] text-ink-400 mb-3">Settlement math</div>
          <div className="rounded-lg bg-canvas-soft ring-1 ring-ink-200/50 divide-y divide-ink-100/60">
            <MathRow label="Gross box office" value={formatMoney(grossSoFar)} />
            <MathRow
              label="Platform & CC fees"
              value={`− ${formatMoney(totalFees)}`}
              muted
            />
            <MathRow
              label="Net box office"
              value={formatMoney(grossSoFar - totalFees)}
              bold
            />
            <MathRow
              label="Expenses (passed through)"
              value={`− ${formatMoney(totalExpenses)}`}
              muted
            />
            {calcSteps.map((step, i) => (
              <MathRow
                key={i}
                label={step.label}
                value={formatMoney(step.value)}
                note={step.note}
              />
            ))}
            {totalToArtist != null && (
              <MathRow
                label="Total to artist"
                value={formatMoney(totalToArtist)}
                bold
                accent
              />
            )}
          </div>
        </div>

        {/* Sign-off status chip */}
        <div className="flex items-center justify-between pt-1">
          <div className="text-[12px] text-ink-500">
            {settlement.structuredSignoffAt
              ? `Structured sign-off recorded ${new Date(settlement.structuredSignoffAt as Date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
              : "No structured sign-off recorded yet"}
          </div>
          {isContradicted ? (
            <PlainBadge variant="rose">Sign-off contradicted by dispute</PlainBadge>
          ) : settlement.status === "signed" || settlement.status === "paid" || settlement.status === "finalized" ? (
            <PlainBadge variant="brand">Signed</PlainBadge>
          ) : settlement.status === "disputed" ? (
            <PlainBadge variant="rose">Disputed</PlainBadge>
          ) : (
            <PlainBadge variant="default">Pending sign-off</PlainBadge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function MathRow({
  label,
  value,
  note,
  muted = false,
  bold = false,
  accent = false,
}: {
  label: string;
  value: string;
  note?: string;
  muted?: boolean;
  bold?: boolean;
  accent?: boolean;
}) {
  return (
    <div className={`flex items-baseline justify-between px-4 py-2.5 ${bold ? "font-semibold" : ""}`}>
      <div>
        <div className={`text-[13px] ${muted ? "text-ink-400" : "text-ink-700"}`}>{label}</div>
        {note && <div className="text-[11px] text-ink-400 mt-0.5">{note}</div>}
      </div>
      <div className={`text-[13.5px] font-mono tabular ${accent ? "text-brand-700 font-bold" : muted ? "text-ink-400" : "text-ink-900"}`}>
        {value}
      </div>
    </div>
  );
}

function SignoffSection({
  settlement,
  isContradicted = false,
}: {
  settlement: Settlement;
  isContradicted?: boolean;
}) {
  return (
    <Card accent={isContradicted ? "rose" : undefined}>
      <CardHeader>
        <div>
          <CardTitle>Sign-off & notes</CardTitle>
          {isContradicted && (
            <CardDescription className="text-rose-700">
              Sign-off text is positive but status is disputed — see contradiction flag above.
            </CardDescription>
          )}
        </div>
        {isContradicted && (
          <PlainBadge variant="rose">Contradiction</PlainBadge>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        {settlement.signoffText && (
          <div>
            <div className={`eyebrow text-[10px] mb-2 ${isContradicted ? "text-rose-600" : "text-ink-500"}`}>
              From the artist team
            </div>
            <div className={`text-[13px] text-ink-800 rounded-lg p-4 ring-1 leading-relaxed ${isContradicted ? "bg-rose-50/40 ring-rose-200/60" : "bg-canvas-soft ring-ink-200/60"}`}>
              &ldquo;{settlement.signoffText}&rdquo;
            </div>
          </div>
        )}
        {settlement.notes && (
          <div>
            <div className="eyebrow text-[10px] text-ink-500 mb-2">
              Mariana&apos;s settlement notes
            </div>
            <div className="text-[12.5px] text-ink-800 bg-canvas-soft rounded-lg p-4 ring-1 ring-ink-200/60 leading-relaxed">
              {settlement.notes}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Row({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="flex items-baseline justify-between py-2.5">
      <div>
        <div className="text-[13px] text-ink-600">{label}</div>
        {note && (
          <div className="text-[11.5px] text-ink-400 mt-0.5 max-w-md leading-snug">
            {note}
          </div>
        )}
      </div>
      <div className="text-[13.5px] text-ink-900 font-mono tabular">
        {value}
      </div>
    </div>
  );
}
