"use client";

import { useState } from "react";
import { Sparkles, AlertTriangle, CheckCircle, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ParsedDealTerms } from "@/app/api/parse-deal-terms/route";

type Ambiguity = ParsedDealTerms["ambiguities"][number];

type Props = {
  dealId: string;
  hasFreetext: boolean;
  parsedTermsAt: string | null; // ISO string from server
};

type State =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "confirm"; parsed: ParsedDealTerms; hasAmbiguities: boolean; mocked: boolean; mockedReason?: string }
  | { phase: "resolving"; parsed: ParsedDealTerms; answers: Record<string, string> }
  | { phase: "saving" }
  | { phase: "saved"; at: string };

function formatMoney(n: number) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function formatPct(n: number) {
  return `${(n * 100).toFixed(0)}%`;
}

export function ParseDealTermsPanel({ dealId, hasFreetext, parsedTermsAt }: Props) {
  const [state, setState] = useState<State>({ phase: "idle" });
  const [lastParsedAt, setLastParsedAt] = useState<string | null>(parsedTermsAt);

  async function handleParse() {
    setState({ phase: "loading" });
    try {
      const res = await fetch("/api/parse-deal-terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dealId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setState({ phase: "error", message: data.error ?? "Parse failed." });
        return;
      }
      setState({
        phase: "confirm",
        parsed: data.parsed,
        hasAmbiguities: data.hasAmbiguities,
        mocked: data.mocked ?? false,
        mockedReason: data.mockedReason,
      });
    } catch {
      setState({ phase: "error", message: "Network error. Please try again." });
    }
  }

  async function handleSave(parsed: ParsedDealTerms, answers: Record<string, string>) {
    // Merge ambiguity answers into the parsed terms before saving.
    const merged = { ...parsed };
    for (const [field, value] of Object.entries(answers)) {
      if (field === "marketingRecoupScope") {
        merged.marketingRecoupScope = value as "inside_cap" | "outside_cap";
      }
    }

    setState({ phase: "saving" });
    try {
      const res = await fetch("/api/parse-deal-terms", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dealId, terms: merged }),
      });
      if (!res.ok) {
        const data = await res.json();
        setState({ phase: "error", message: data.error ?? "Save failed." });
        return;
      }
      const now = new Date().toISOString();
      setLastParsedAt(now);
      setState({ phase: "saved", at: now });
    } catch {
      setState({ phase: "error", message: "Network error. Please try again." });
    }
  }

  return (
    <div className="mt-5 pt-5 border-t border-ink-100/80">
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="eyebrow text-[10px] text-ink-500 mb-0.5">AI deal term parser</div>
          {lastParsedAt && state.phase !== "saved" && (
            <div className="text-[11px] text-ink-400">
              Last parsed {new Date(lastParsedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            </div>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleParse}
          disabled={!hasFreetext || state.phase === "loading" || state.phase === "saving"}
          title={!hasFreetext ? "No deal notes to parse" : undefined}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {state.phase === "loading" ? "Parsing…" : "Parse deal terms"}
        </Button>
      </div>

      {state.phase === "error" && (
        <div className="rounded-lg bg-rose-50 ring-1 ring-rose-200/60 p-4 text-[13px] text-rose-800 flex gap-2 items-start">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          {state.message}
        </div>
      )}

      {(state.phase === "confirm" || state.phase === "resolving") && (
        <ParseConfirmCard
          parsed={state.parsed}
          onSave={(answers) => handleSave(state.parsed, answers)}
          onDiscard={() => setState({ phase: "idle" })}
          saving={false}
          mocked={state.phase === "confirm" ? state.mocked : false}
          mockedReason={state.phase === "confirm" ? state.mockedReason : undefined}
        />
      )}

      {state.phase === "saving" && (
        <div className="rounded-lg bg-ink-50 ring-1 ring-ink-200/40 p-4 text-[13px] text-ink-500">
          Saving parsed terms…
        </div>
      )}

      {state.phase === "saved" && (
        <div className="rounded-lg bg-emerald-50 ring-1 ring-emerald-200/60 p-4 flex gap-2 items-center text-[13px] text-emerald-800">
          <CheckCircle className="h-4 w-4 shrink-0" />
          Deal terms saved. Structured fields are now populated from the AI parse.
        </div>
      )}
    </div>
  );
}

function ParseConfirmCard({
  parsed,
  onSave,
  onDiscard,
  saving,
  mocked,
  mockedReason,
}: {
  parsed: ParsedDealTerms;
  onSave: (answers: Record<string, string>) => void;
  onDiscard: () => void;
  saving: boolean;
  mocked: boolean;
  mockedReason?: string;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const unresolvedAmbiguities = parsed.ambiguities.filter((a) => !(a.field in answers));
  const canSave = unresolvedAmbiguities.length === 0;

  return (
    <div className="rounded-lg ring-1 ring-ink-200/60 bg-canvas-soft overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-ink-100/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-brand-700" />
          <span className="text-[12.5px] font-medium text-ink-900">AI-extracted deal terms</span>
        </div>
        <div className="flex items-center gap-2">
          {mocked && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 ring-1 ring-amber-200/60"
              title={
                mockedReason === "coastal_spell_demo"
                  ? "This is the Coastal Spell demo — response is pre-built to illustrate the marketing recoup ambiguity."
                  : "No ANTHROPIC_API_KEY set — response reflects existing structured fields."
              }
            >
              {mockedReason === "coastal_spell_demo" ? "Demo response" : "Mock · no API key"}
            </span>
          )}
          <span className="text-[11px] text-ink-400">Review before saving</span>
        </div>
      </div>

      {/* Parsed fields */}
      <div className="px-4 py-4 grid grid-cols-2 sm:grid-cols-3 gap-4">
        <ParsedField
          label="Guarantee"
          value={parsed.guaranteeAmount != null ? formatMoney(parsed.guaranteeAmount) : null}
        />
        <ParsedField
          label="Percentage"
          value={
            parsed.percentage != null
              ? `${formatPct(parsed.percentage)}${parsed.percentageBasis ? ` of ${parsed.percentageBasis}` : ""}`
              : null
          }
        />
        <ParsedField
          label="Expense cap"
          value={parsed.expenseCap != null ? formatMoney(parsed.expenseCap) : null}
        />
        <ParsedField
          label="Hospitality cap"
          value={parsed.hospitalityCap != null ? formatMoney(parsed.hospitalityCap) : null}
        />
        <ParsedField
          label="Marketing recoup"
          value={parsed.marketingRecoupAmount != null ? formatMoney(parsed.marketingRecoupAmount) : null}
        />
        <ParsedField
          label="Recoup scope"
          value={
            parsed.marketingRecoupScope === "inside_cap"
              ? "Inside expense cap"
              : parsed.marketingRecoupScope === "outside_cap"
                ? "Outside cap (off gross)"
                : null
          }
          ambiguous={parsed.marketingRecoupScope === null && parsed.marketingRecoupAmount != null}
        />
      </div>

      {/* Ambiguities */}
      {parsed.ambiguities.length > 0 && (
        <div className="px-4 pb-4 space-y-3">
          <div className="text-[11px] font-medium text-amber-800 flex items-center gap-1.5 pt-1">
            <AlertTriangle className="h-3.5 w-3.5" />
            {parsed.ambiguities.length === 1
              ? "1 ambiguity needs your input before saving"
              : `${parsed.ambiguities.length} ambiguities need your input before saving`}
          </div>
          {parsed.ambiguities.map((amb) => (
            <AmbiguityQuestion
              key={amb.field}
              ambiguity={amb}
              answer={answers[amb.field]}
              onAnswer={(val) => setAnswers((prev) => ({ ...prev, [amb.field]: val }))}
            />
          ))}
        </div>
      )}

      {/* Actions */}
      <div className="px-4 py-3 border-t border-ink-100/80 flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
        <Button
          variant="brand"
          size="sm"
          onClick={() => onSave(answers)}
          disabled={!canSave || saving}
          title={!canSave ? "Answer all questions above before saving" : undefined}
        >
          <ChevronRight className="h-3.5 w-3.5" />
          {saving ? "Saving…" : "Save parsed terms"}
        </Button>
      </div>
    </div>
  );
}

function ParsedField({
  label,
  value,
  ambiguous = false,
}: {
  label: string;
  value: string | null;
  ambiguous?: boolean;
}) {
  return (
    <div>
      <div className="eyebrow text-[10px] text-ink-400 mb-0.5">{label}</div>
      {ambiguous ? (
        <div className="text-[12.5px] text-amber-700 font-medium flex items-center gap-1">
          <AlertTriangle className="h-3 w-3" /> Ambiguous
        </div>
      ) : value != null ? (
        <div className="text-[12.5px] font-mono tabular text-ink-900">{value}</div>
      ) : (
        <div className="text-[12.5px] text-ink-300">—</div>
      )}
    </div>
  );
}

function AmbiguityQuestion({
  ambiguity,
  answer,
  onAnswer,
}: {
  ambiguity: Ambiguity;
  answer: string | undefined;
  onAnswer: (val: string) => void;
}) {
  const defaultOptions =
    ambiguity.field === "marketingRecoupScope"
      ? [
          { value: "inside_cap", label: "Inside expense cap", description: "The recoup counts against the cap ceiling — total capped expenses can't exceed the cap." },
          { value: "outside_cap", label: "Outside cap (off gross)", description: "The recoup is a separate deduction from gross, in addition to capped expenses." },
        ]
      : ambiguity.options?.map((o) => ({ value: o, label: o, description: "" })) ?? [];

  return (
    <div className="rounded-lg bg-amber-50/70 ring-1 ring-amber-200/50 p-3.5">
      <div className="text-[12.5px] text-ink-800 font-medium mb-2.5">{ambiguity.question}</div>
      {defaultOptions.length > 0 ? (
        <div className="space-y-2">
          {defaultOptions.map((opt) => (
            <label
              key={opt.value}
              className={`flex items-start gap-2.5 rounded-md px-3 py-2.5 cursor-pointer ring-1 transition-all ${
                answer === opt.value
                  ? "bg-white ring-brand-400 shadow-sm"
                  : "bg-white/60 ring-amber-200/50 hover:bg-white hover:ring-amber-300"
              }`}
            >
              <input
                type="radio"
                name={ambiguity.field}
                value={opt.value}
                checked={answer === opt.value}
                onChange={() => onAnswer(opt.value)}
                className="mt-0.5 accent-brand-700 shrink-0"
              />
              <div>
                <div className="text-[12.5px] font-medium text-ink-800">{opt.label}</div>
                {opt.description && (
                  <div className="text-[11px] text-ink-500 mt-0.5 leading-snug">{opt.description}</div>
                )}
              </div>
            </label>
          ))}
        </div>
      ) : (
        <input
          type="text"
          className="w-full rounded-md border border-amber-200 bg-white px-3 py-1.5 text-[12.5px] text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-400"
          placeholder="Enter your answer…"
          value={answer ?? ""}
          onChange={(e) => onAnswer(e.target.value)}
        />
      )}
    </div>
  );
}
