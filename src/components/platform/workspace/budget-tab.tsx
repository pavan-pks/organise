"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Plus, Wrench } from "lucide-react";
import { formatINR } from "@/lib/format";
import type { WorkspaceBudgetItem } from "./types";

interface BudgetSummaryData {
  plannedTotal: number;
  actualTotal: number;
  remainingCap: number;
  categories: Array<[string, { planned: number; actual: number }]>;
}

interface BudgetTabProps {
  totalBudget: number;
  budgetItems: WorkspaceBudgetItem[];
  budgetSummary: BudgetSummaryData;
  spendDrafts: Record<number, string>;
  onSpendDraftChange: (budgetItemId: number, value: string) => void;
  onSaveActualSpend: (budgetItemId: number) => void;
  savingBudgetId: number | null;
  isPending: boolean;
  onAddBudgetItem: (input: {
    category: string;
    itemName: string;
    plannedAmountRaw: string;
  }) => Promise<boolean>;
}

export function BudgetTab({
  totalBudget,
  budgetItems,
  budgetSummary,
  spendDrafts,
  onSpendDraftChange,
  onSaveActualSpend,
  savingBudgetId,
  isPending,
  onAddBudgetItem,
}: BudgetTabProps) {
  const [showAddBudget, setShowAddBudget] = useState(false);
  const [category, setCategory] = useState("Operations");
  const [itemName, setItemName] = useState("");
  const [plannedAmountRaw, setPlannedAmountRaw] = useState("2500");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await onAddBudgetItem({
      category,
      itemName,
      plannedAmountRaw,
    });
    if (ok) {
      setItemName("");
      setShowAddBudget(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="stock p-5">
          <p className="text-xs font-medium text-muted">Total budget cap</p>
          <p className="fig mt-1.5 text-2xl font-semibold text-ink">
            {formatINR(totalBudget)}
          </p>
        </div>
        <div className="stock p-5">
          <p className="text-xs font-medium text-muted">Planned total</p>
          <p className="fig mt-1.5 text-2xl font-semibold text-accent-2">
            {formatINR(budgetSummary.plannedTotal)}
          </p>
        </div>
        <div className="stock p-5">
          <p className="text-xs font-medium text-muted">Actual spent</p>
          <p className="fig mt-1.5 text-2xl font-semibold text-ink">
            {formatINR(budgetSummary.actualTotal)}
          </p>
        </div>
        <div className="stock p-5">
          <p className="text-xs font-medium text-muted">Remaining vs cap</p>
          <p
            className={`fig mt-1.5 text-2xl font-semibold ${
              budgetSummary.remainingCap < 0 ? "text-error" : "text-success"
            }`}
          >
            {formatINR(budgetSummary.remainingCap)}
          </p>
        </div>
      </div>

      <section className="stock p-6">
        <h2 className="font-display text-base font-semibold text-ink">
          Category breakdown
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {budgetSummary.categories.map(([cat, totals]) => {
            const pct =
              totalBudget > 0
                ? Math.min(100, Math.round((totals.planned / totalBudget) * 100))
                : 0;
            return (
              <div
                key={cat}
                className="rounded-[var(--radius-input)] border border-rule bg-paper p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">{cat}</span>
                  <span className="fig text-xs font-medium text-muted">
                    {pct}% of cap
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-paper-3">
                  <div
                    className="h-full rounded-full bg-ink"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="fig mt-2 flex items-center justify-between text-xs text-muted">
                  <span>Planned: {formatINR(totals.planned)}</span>
                  <span>Actual: {formatINR(totals.actual)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="stock p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold text-ink">
            Itemized INR budget &amp; actual spend tracker
          </h2>
          <button
            type="button"
            onClick={() => setShowAddBudget((prev) => !prev)}
            className="btn-ink min-h-9 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showAddBudget ? "Cancel" : "Add line item"}</span>
          </button>
        </div>

        {showAddBudget ? (
          <form
            onSubmit={handleSubmit}
            className="mb-5 grid gap-3 rounded-[var(--radius-input)] border border-rule bg-paper p-4 sm:grid-cols-12"
          >
            <div className="sm:col-span-3">
              <label
                htmlFor="new-budget-cat"
                className="mb-1 block text-xs font-medium text-ink"
              >
                Category
              </label>
              <input
                id="new-budget-cat"
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="sm:col-span-5">
              <label
                htmlFor="new-budget-name"
                className="mb-1 block text-xs font-medium text-ink"
              >
                Item name
              </label>
              <input
                id="new-budget-name"
                type="text"
                required
                minLength={2}
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Extra wireless lapel mics"
                className="field-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="new-budget-amount"
                className="mb-1 block text-xs font-medium text-ink"
              >
                Planned (₹)
              </label>
              <input
                id="new-budget-amount"
                type="number"
                min={0}
                required
                value={plannedAmountRaw}
                onChange={(e) => setPlannedAmountRaw(e.target.value)}
                className="field-input fig"
              />
            </div>
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={isPending}
                className="btn-ink w-full text-xs"
              >
                Save item
              </button>
            </div>
          </form>
        ) : null}

        <div className="space-y-3">
          {budgetItems.map((item) => {
            const variance = item.plannedAmount - item.actualSpent;
            const isSaving = savingBudgetId === item.id;
            return (
              <div
                key={item.id}
                className={`flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-input)] border p-4 ${
                  item.wasFixedByCritic
                    ? "border-accent bg-band-butter/40"
                    : "border-rule bg-paper"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-[var(--radius-input)] border border-rule bg-cotton px-2 py-0.5 text-xs font-medium text-ink-2">
                      {item.category}
                    </span>
                    {item.wasFixedByCritic ? (
                      <span className="coral-seal text-xs">
                        <Wrench className="h-3 w-3" />
                        Auto-adjusted
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-ink">
                    {item.itemName}
                  </p>
                  <p className="fig mt-0.5 text-xs text-muted">
                    Planned: {formatINR(item.plannedAmount)} — Variance:{" "}
                    <span
                      className={
                        variance < 0
                          ? "font-semibold text-error"
                          : "font-semibold text-success"
                      }
                    >
                      {variance >= 0 ? "+" : ""}
                      {formatINR(variance)}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor={`spend-${item.id}`}
                    className="text-xs font-medium text-muted"
                  >
                    Actual (₹)
                  </label>
                  <input
                    id={`spend-${item.id}`}
                    type="number"
                    min={0}
                    max={1000000000}
                    value={spendDrafts[item.id] ?? String(item.actualSpent)}
                    onChange={(e) => onSpendDraftChange(item.id, e.target.value)}
                    className="field-input fig w-28"
                  />
                  <button
                    type="button"
                    onClick={() => onSaveActualSpend(item.id)}
                    disabled={isPending && isSaving}
                    className="btn-ink min-h-9 px-3 text-xs"
                  >
                    {isSaving ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : null}
                    <span>Save</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
