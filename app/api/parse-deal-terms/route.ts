import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { deals } from "@/db/schema";
import { eq } from "drizzle-orm";

// Lazily instantiated — Anthropic() throws at construction if no key is set,
// so we must not call it at module load time.
function getAnthropicClient() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Anthropic = require("@anthropic-ai/sdk").default;
  return new Anthropic();
}

// Cached — the system prompt is stable across all parse requests.
const SYSTEM_PROMPT = `You are a music industry settlement analyst specializing in live music deal terms. Your job is to extract structured deal terms from freetext deal notes written by bookers and agents.

Rules:
- Extract only what is explicitly stated. Do not infer or guess.
- If a term is ambiguous or could be interpreted multiple ways, set its value to null and add an entry to the ambiguities array with a specific clarifying question.
- The most common ambiguity is marketing recoup scope: whether a marketing recoup comes off the top before the expense cap is applied (outside_cap — an additional deduction from gross, separate from capped expenses), or whether it counts against the expense cap ceiling (inside_cap — the recoup is one of the expenses that the cap limits). This distinction changes the artist payout and is frequently the source of disputes. If the deal notes say something like "marketing recoup of $X against gross" alongside an expense cap but do not explicitly clarify the relationship, flag this as ambiguous.
- Express percentages as decimals (80% → 0.80).
- All dollar amounts should be plain numbers, not strings.
- If no marketing recoup is mentioned, set both marketingRecoupAmount and marketingRecoupScope to null.
- If a marketing recoup amount is present but its scope relative to the expense cap is unclear, set marketingRecoupAmount to the number, marketingRecoupScope to null, and add an ambiguity entry with a concrete question.`;

export type ParsedDealTerms = {
  guaranteeAmount: number | null;
  percentage: number | null;
  percentageBasis: "gross" | "net" | null;
  expenseCap: number | null;
  hospitalityCap: number | null;
  marketingRecoupAmount: number | null;
  marketingRecoupScope: "inside_cap" | "outside_cap" | null;
  ambiguities: Array<{
    field: string;
    question: string;
    options?: string[];
  }>;
};

// ─── Mock helpers ────────────────────────────────────────────────────────────

const COASTAL_SPELL_DEAL_ID = "deal_show_coastal_spell_dispute";

/**
 * Returns true when we should skip the real API call and use a mock response:
 * - No ANTHROPIC_API_KEY in the environment, OR
 * - The request is for the Coastal Spell dispute deal (always mocked so the
 *   demo flow works consistently regardless of key availability).
 */
function shouldMock(dealId: string): boolean {
  return !process.env.ANTHROPIC_API_KEY || dealId === COASTAL_SPELL_DEAL_ID;
}

/**
 * The canonical mock for the Coastal Spell dispute deal.
 * Mirrors the real-world ambiguity from the March 2025 WME dispute exactly.
 */
function coastalSpellMock(): ParsedDealTerms {
  return {
    guaranteeAmount: 5000,
    percentage: 0.80,
    percentageBasis: "net",
    expenseCap: 2500,
    hospitalityCap: 500,
    marketingRecoupAmount: 900,
    marketingRecoupScope: null, // deliberately ambiguous — this is the flagged case
    ambiguities: [
      {
        field: "marketingRecoupScope",
        question:
          'The deal email is ambiguous about whether the $900 marketing recoup sits inside or outside the $2,500 expense cap. The notes say "marketing recoup of $900 against gross" alongside "expenses capped $2,500" — but it\'s not clear if the recoup counts toward the cap ceiling or is a separate deduction from gross. Which applies?',
        options: ["inside_cap", "outside_cap"],
      },
    ],
  };
}

/**
 * Generic mock for any other deal when no API key is set.
 * Reflects the structured fields already on the deal record so the UI
 * still exercises the full parse → confirm → save flow with realistic data.
 */
function genericMock(deal: typeof deals.$inferSelect): ParsedDealTerms {
  return {
    guaranteeAmount: deal.guaranteeAmount ?? null,
    percentage: deal.percentage ?? null,
    percentageBasis: deal.percentageBasis ?? null,
    expenseCap: deal.expenseCap ?? null,
    hospitalityCap: deal.hospitalityCap ?? null,
    marketingRecoupAmount: deal.marketingRecoupAmount ?? null,
    marketingRecoupScope: deal.marketingRecoupScope ?? null,
    ambiguities: [], // no ambiguity questions when reflecting existing structured data
  };
}

// ─── Route handlers ───────────────────────────────────────────────────────────

// POST /api/parse-deal-terms — parses freetext and returns terms + ambiguities.
// Does NOT write to the database; PATCH saves confirmed terms.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const dealId = typeof body?.dealId === "string" ? body.dealId : null;

  if (!dealId) {
    return NextResponse.json({ error: "dealId is required" }, { status: 400 });
  }

  const [deal] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!deal) {
    return NextResponse.json({ error: "Deal not found" }, { status: 404 });
  }
  if (!deal.dealNotesFreetext?.trim()) {
    return NextResponse.json(
      { error: "This deal has no freetext notes to parse." },
      { status: 400 },
    );
  }

  // ── Mock path ──
  if (shouldMock(dealId)) {
    const parsed =
      dealId === COASTAL_SPELL_DEAL_ID ? coastalSpellMock() : genericMock(deal);

    return NextResponse.json({
      dealId,
      parsed,
      hasAmbiguities: parsed.ambiguities.length > 0,
      mocked: true,
      mockedReason:
        dealId === COASTAL_SPELL_DEAL_ID
          ? "coastal_spell_demo"
          : "no_api_key",
      existingParsedAt: deal.parsedTermsAt
        ? (deal.parsedTermsAt as Date).toISOString()
        : null,
    });
  }

  // ── Live API path ──
  const client = getAnthropicClient();

  const response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1024,
    system: [
      {
        type: "text",
        text: SYSTEM_PROMPT,
        cache_control: { type: "ephemeral" },
      },
    ],
    tools: [
      {
        name: "extract_deal_terms",
        description:
          "Extract structured deal terms from freetext deal notes. Use null for any field that is absent or ambiguous.",
        input_schema: {
          type: "object" as const,
          properties: {
            guaranteeAmount: {
              type: ["number", "null"] as unknown as "number",
              description:
                "Flat guarantee in dollars, or null if not a guarantee deal.",
            },
            percentage: {
              type: ["number", "null"] as unknown as "number",
              description:
                "Artist percentage share as a decimal (0.80 = 80%), or null.",
            },
            percentageBasis: {
              type: ["string", "null"] as unknown as "string",
              enum: ["gross", "net", null],
              description:
                "Whether percentage applies to gross or net box office.",
            },
            expenseCap: {
              type: ["number", "null"] as unknown as "number",
              description:
                "Maximum deductible expenses before percentage is applied, in dollars. Null if no cap.",
            },
            hospitalityCap: {
              type: ["number", "null"] as unknown as "number",
              description:
                "Separate hospitality expense ceiling in dollars, or null.",
            },
            marketingRecoupAmount: {
              type: ["number", "null"] as unknown as "number",
              description:
                "Marketing recoup dollar amount, or null if no recoup mentioned.",
            },
            marketingRecoupScope: {
              type: ["string", "null"] as unknown as "string",
              enum: ["inside_cap", "outside_cap", null],
              description:
                "inside_cap: recoup counts against the expense cap (reduces remaining cap headroom). outside_cap: recoup is a separate deduction from gross, in addition to capped expenses. Set to null if ambiguous — do not guess.",
            },
            ambiguities: {
              type: "array" as const,
              description:
                "Fields that are ambiguous or missing from the notes and need booker clarification before saving.",
              items: {
                type: "object" as const,
                properties: {
                  field: {
                    type: "string" as const,
                    description: "The field name that is ambiguous.",
                  },
                  question: {
                    type: "string" as const,
                    description:
                      "A specific, concrete question to ask the booker. Reference the actual deal language where possible.",
                  },
                  options: {
                    type: "array" as const,
                    items: { type: "string" as const },
                    description: "Possible choices the booker can select from.",
                  },
                },
                required: ["field", "question"],
              },
            },
          },
          required: [
            "guaranteeAmount",
            "percentage",
            "percentageBasis",
            "expenseCap",
            "hospitalityCap",
            "marketingRecoupAmount",
            "marketingRecoupScope",
            "ambiguities",
          ],
        },
      },
    ],
    tool_choice: { type: "tool", name: "extract_deal_terms" },
    messages: [
      {
        role: "user",
        content: `Extract the structured deal terms from these deal notes:\n\n${deal.dealNotesFreetext}`,
      },
    ],
  });

  const toolUse = response.content.find((b: { type: string }) => b.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") {
    return NextResponse.json(
      { error: "Unexpected AI response format." },
      { status: 500 },
    );
  }

  const parsed = (toolUse as { type: "tool_use"; input: ParsedDealTerms }).input;

  return NextResponse.json({
    dealId,
    parsed,
    hasAmbiguities: parsed.ambiguities.length > 0,
    mocked: false,
    existingParsedAt: deal.parsedTermsAt
      ? (deal.parsedTermsAt as Date).toISOString()
      : null,
  });
}

// PATCH /api/parse-deal-terms — saves confirmed parsed terms to the deals table.
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const dealId = typeof body?.dealId === "string" ? body.dealId : null;
  const terms: Partial<ParsedDealTerms> = body?.terms ?? {};

  if (!dealId) {
    return NextResponse.json({ error: "dealId is required" }, { status: 400 });
  }

  const [deal] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!deal) {
    return NextResponse.json({ error: "Deal not found" }, { status: 404 });
  }

  await db
    .update(deals)
    .set({
      guaranteeAmount: terms.guaranteeAmount ?? null,
      percentage: terms.percentage ?? null,
      percentageBasis: terms.percentageBasis ?? null,
      expenseCap: terms.expenseCap ?? null,
      hospitalityCap: terms.hospitalityCap ?? null,
      marketingRecoupAmount: terms.marketingRecoupAmount ?? null,
      marketingRecoupScope: terms.marketingRecoupScope ?? null,
      parsedTermsAt: new Date(),
    })
    .where(eq(deals.id, dealId));

  return NextResponse.json({ ok: true });
}
