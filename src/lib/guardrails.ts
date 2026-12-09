import type {
  GuardrailViolation,
  WorkhorseOutput,
} from "@/lib/schemas";

export interface GuardrailVenueEvent {
  id: number;
  title: string;
  startTime: Date;
  endTime: Date;
}

export interface GuardrailScheduleItemInput {
  key: string;
  startTime: string | Date;
  endTime: string | Date;
  activity: string;
}

export interface GuardrailBudgetItemInput {
  key: string;
  itemName: string;
  plannedAmount: number;
}

export interface GuardrailInput {
  totalBudget: number;
  seatLimit: number;
  venueCapacity: number;
  venueName: string;
  eventStart: Date;
  eventEnd: Date;
  existingVenueEvents: GuardrailVenueEvent[];
  scheduleItems: GuardrailScheduleItemInput[];
  budgetItems: GuardrailBudgetItemInput[];
}

export interface GuardrailReport {
  passed: boolean;
  plannedTotal: number;
  remainingBudget: number;
  violations: GuardrailViolation[];
}

export interface GuardrailRepairContext {
  totalBudget: number;
  eventStart: Date;
  eventEnd: Date;
}

function toValidDate(value: string | Date): Date | null {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function runDeterministicGuardrails(
  input: GuardrailInput,
): GuardrailReport {
  const violations: GuardrailViolation[] = [];

  // 1. Budget Cap Check
  let plannedTotal = 0;
  for (const item of input.budgetItems) {
    if (!Number.isFinite(item.plannedAmount) || item.plannedAmount < 0) {
      violations.push({
        code: "NEGATIVE_BUDGET",
        target: "budget",
        targetKey: item.key,
        message: `Budget item "${item.itemName}" has an invalid or negative amount (${String(item.plannedAmount)}).`,
        delta: Number.isFinite(item.plannedAmount) ? item.plannedAmount : 0,
      });
    } else {
      plannedTotal += item.plannedAmount;
    }
  }

  if (!Number.isFinite(input.totalBudget) || input.totalBudget < 0) {
    violations.push({
      code: "NEGATIVE_BUDGET",
      target: "budget",
      message: `Event totalBudget (${String(input.totalBudget)}) cannot be negative.`,
      delta: Number.isFinite(input.totalBudget) ? input.totalBudget : 0,
    });
  } else if (plannedTotal > input.totalBudget) {
    const delta = plannedTotal - input.totalBudget;
    violations.push({
      code: "BUDGET_EXCEEDED",
      target: "budget",
      message: `Planned budget total (${plannedTotal}) exceeds cap (${input.totalBudget}) by ${delta}.`,
      delta,
    });
  }

  // 2. Schedule Bounds & Overlap Checks
  const eventStartDate = toValidDate(input.eventStart);
  const eventEndDate = toValidDate(input.eventEnd);
  const hasValidWindow =
    eventStartDate !== null &&
    eventEndDate !== null &&
    eventStartDate.getTime() < eventEndDate.getTime();

  if (!hasValidWindow) {
    violations.push({
      code: "INVALID_TIME_RANGE",
      target: "schedule",
      message: "Event startTime and endTime must form a valid range with startTime < endTime.",
    });
  }

  interface ParsedInterval {
    key: string;
    activity: string;
    startMs: number;
    endMs: number;
  }

  const parsedIntervals: ParsedInterval[] = [];

  for (const item of input.scheduleItems) {
    const start = toValidDate(item.startTime);
    const end = toValidDate(item.endTime);

    if (start === null || end === null) {
      violations.push({
        code: "INVALID_TIME_RANGE",
        target: "schedule",
        targetKey: item.key,
        message: `Schedule item "${item.activity}" has an unparseable start or end timestamp.`,
      });
      continue;
    }

    const startMs = start.getTime();
    const endMs = end.getTime();

    if (startMs >= endMs) {
      violations.push({
        code: "INVALID_TIME_RANGE",
        target: "schedule",
        targetKey: item.key,
        message: `Schedule item "${item.activity}" has startTime >= endTime.`,
      });
      continue;
    }

    if (
      hasValidWindow &&
      (startMs < eventStartDate.getTime() || endMs > eventEndDate.getTime())
    ) {
      violations.push({
        code: "OUTSIDE_EVENT_WINDOW",
        target: "schedule",
        targetKey: item.key,
        message: `Schedule item "${item.activity}" falls outside the event window [${eventStartDate.toISOString()}, ${eventEndDate.toISOString()}].`,
      });
    }

    parsedIntervals.push({
      key: item.key,
      activity: item.activity,
      startMs,
      endMs,
    });
  }

  const sortedIntervals = [...parsedIntervals].sort((a, b) =>
    a.startMs !== b.startMs ? a.startMs - b.startMs : a.endMs - b.endMs,
  );

  for (let i = 0; i < sortedIntervals.length; i += 1) {
    const a = sortedIntervals[i];
    for (let j = i + 1; j < sortedIntervals.length; j += 1) {
      const b = sortedIntervals[j];
      // Sorted by startMs ascending: once b.startMs >= a.endMs, no later item can overlap `a`
      if (b.startMs >= a.endMs) {
        break;
      }
      if (a.startMs < b.endMs && b.startMs < a.endMs) {
        violations.push({
          code: "SCHEDULE_OVERLAP",
          target: "schedule",
          targetKey: b.key,
          message: `Schedule item "${b.activity}" (${new Date(b.startMs).toISOString()}–${new Date(b.endMs).toISOString()}) overlaps with "${a.activity}" (${new Date(a.startMs).toISOString()}–${new Date(a.endMs).toISOString()}).`,
        });
      }
    }
  }

  // 3. Venue Capacity Check
  if (
    !Number.isFinite(input.seatLimit) ||
    !Number.isFinite(input.venueCapacity) ||
    input.seatLimit < 1 ||
    input.seatLimit > input.venueCapacity
  ) {
    violations.push({
      code: "CAPACITY_EXCEEDED",
      target: "capacity",
      message: `Requested seat limit (${input.seatLimit}) exceeds "${input.venueName}" capacity (${input.venueCapacity}).`,
      delta: input.seatLimit - input.venueCapacity,
    });
  }

  // 4. Venue Date/Time Collision Check
  if (hasValidWindow) {
    const reqStartMs = eventStartDate.getTime();
    const reqEndMs = eventEndDate.getTime();

    for (const existing of input.existingVenueEvents) {
      const exStart = toValidDate(existing.startTime);
      const exEnd = toValidDate(existing.endTime);
      if (!exStart || !exEnd) {
        continue;
      }
      const exStartMs = exStart.getTime();
      const exEndMs = exEnd.getTime();

      if (reqStartMs < exEndMs && exStartMs < reqEndMs) {
        violations.push({
          code: "VENUE_COLLISION",
          target: "venue",
          targetKey: String(existing.id),
          message: `Venue "${input.venueName}" is already booked for "${existing.title}" (ID #${existing.id}) from ${exStart.toISOString()} to ${exEnd.toISOString()}.`,
        });
      }
    }
  }

  const remainingBudget = Number.isFinite(input.totalBudget)
    ? input.totalBudget - plannedTotal
    : 0;

  return {
    passed: violations.length === 0,
    plannedTotal,
    remainingBudget,
    violations,
  };
}

export function enforceDeterministicRepairs(
  draft: WorkhorseOutput,
  _report: GuardrailReport,
  context: GuardrailRepairContext,
): WorkhorseOutput {
  const safeBudgetCap =
    Number.isFinite(context.totalBudget) && context.totalBudget > 0
      ? Math.floor(context.totalBudget)
      : 0;

  // 1. Repair budget items
  const sanitizedBudget = draft.budgetItems.map((item) => {
    if (!Number.isFinite(item.plannedAmount) || item.plannedAmount < 0) {
      return {
        ...item,
        plannedAmount: 0,
        wasFixedByCritic: true,
      };
    }
    return { ...item, plannedAmount: Math.floor(item.plannedAmount) };
  });

  const currentTotal = sanitizedBudget.reduce(
    (sum, item) => sum + item.plannedAmount,
    0,
  );

  const repairedBudgetItems = sanitizedBudget.map((item) => {
    if (safeBudgetCap === 0) {
      if (item.plannedAmount !== 0) {
        return { ...item, plannedAmount: 0, wasFixedByCritic: true };
      }
      return item;
    }

    if (currentTotal > safeBudgetCap) {
      const scaled = Math.max(
        0,
        Math.floor((item.plannedAmount * safeBudgetCap) / currentTotal),
      );
      if (scaled !== item.plannedAmount) {
        return { ...item, plannedAmount: scaled, wasFixedByCritic: true };
      }
    }

    return item;
  });

  // 2. Repair schedule items
  const windowStartMs = context.eventStart.getTime();
  const windowEndMs = context.eventEnd.getTime();
  const windowDurationMs = Math.max(1, windowEndMs - windowStartMs);

  const itemCount = Math.max(1, draft.scheduleItems.length);
  const fallbackSlotMs = Math.max(1, Math.floor(windowDurationMs / itemCount));

  interface WorkingScheduleItem {
    index: number;
    item: WorkhorseOutput["scheduleItems"][number];
    origStartMs: number;
    origEndMs: number;
    startMs: number;
    endMs: number;
    durationMs: number;
    changed: boolean;
  }

  const working: WorkingScheduleItem[] = draft.scheduleItems.map(
    (item, index) => {
      const parsedStart = Date.parse(item.startTime);
      const parsedEnd = Date.parse(item.endTime);

      const hasValidRaw =
        !Number.isNaN(parsedStart) &&
        !Number.isNaN(parsedEnd) &&
        parsedStart < parsedEnd;

      if (!hasValidRaw) {
        const defaultStart = Math.min(
          windowEndMs - 1,
          windowStartMs + index * Math.min(fallbackSlotMs, Math.floor(windowDurationMs / itemCount)),
        );
        const defaultEnd = Math.min(
          windowEndMs,
          Math.max(defaultStart + 1, defaultStart + fallbackSlotMs),
        );
        return {
          index,
          item,
          origStartMs: parsedStart,
          origEndMs: parsedEnd,
          startMs: defaultStart,
          endMs: defaultEnd,
          durationMs: Math.max(1, defaultEnd - defaultStart),
          changed: true,
        };
      }

      const rawDuration = Math.max(1, parsedEnd - parsedStart);
      let startMs = parsedStart;
      let endMs = parsedEnd;
      let changed = false;

      if (endMs <= windowStartMs) {
        startMs = windowStartMs;
        endMs = Math.min(windowEndMs, windowStartMs + rawDuration);
        changed = true;
      } else if (startMs >= windowEndMs) {
        endMs = windowEndMs;
        startMs = Math.max(windowStartMs, windowEndMs - rawDuration);
        changed = true;
      } else {
        if (startMs < windowStartMs) {
          startMs = windowStartMs;
          changed = true;
        }
        if (endMs > windowEndMs) {
          endMs = windowEndMs;
          changed = true;
        }
        if (startMs >= endMs) {
          endMs = Math.min(windowEndMs, startMs + 1);
          if (startMs >= endMs) {
            startMs = Math.max(windowStartMs, windowEndMs - 1);
            endMs = windowEndMs;
          }
          changed = true;
        }
      }

      return {
        index,
        item,
        origStartMs: parsedStart,
        origEndMs: parsedEnd,
        startMs,
        endMs,
        durationMs: Math.max(1, endMs - startMs),
        changed,
      };
    },
  );

  const sorted = [...working].sort((a, b) =>
    a.startMs !== b.startMs
      ? a.startMs - b.startMs
      : a.endMs !== b.endMs
        ? a.endMs - b.endMs
        : a.index - b.index,
  );

  // Attempt minimal right-shift first (preserves non-overlapping earlier items untouched)
  let shiftCursor = windowStartMs;
  const shiftedPositions = sorted.map((entry) => {
    const newStart = Math.max(entry.startMs, shiftCursor);
    const newEnd = newStart + entry.durationMs;
    shiftCursor = newEnd;
    return { entry, newStart, newEnd };
  });

  let finalPositions: Array<{
    entry: WorkingScheduleItem;
    newStart: number;
    newEnd: number;
  }>;

  if (shiftCursor <= windowEndMs) {
    finalPositions = shiftedPositions;
  } else {
    // If windowDurationMs < sorted.length (e.g. 1-ms window), collapse into at most
    // windowDurationMs items so every item has strictly positive duration (start < end).
    const maxFittingItems = Math.max(1, Math.min(sorted.length, windowDurationMs));
    const entriesToPack: WorkingScheduleItem[] =
      sorted.length > maxFittingItems
        ? [
            ...sorted.slice(0, maxFittingItems - 1),
            {
              ...sorted[maxFittingItems - 1],
              item: {
                ...sorted[maxFittingItems - 1].item,
                activity: sorted
                  .slice(maxFittingItems - 1)
                  .map((e) => e.item.activity)
                  .join(" / "),
              },
              durationMs: sorted
                .slice(maxFittingItems - 1)
                .reduce((sum, e) => sum + e.durationMs, 0),
              changed: true,
            },
          ]
        : sorted;

    // Pack sequentially from windowStartMs, compressing durations proportionally if total exceeds window
    const totalDurationMs = entriesToPack.reduce(
      (sum, entry) => sum + entry.durationMs,
      0,
    );

    let allocatedDurations: number[];
    if (totalDurationMs <= windowDurationMs) {
      allocatedDurations = entriesToPack.map((entry) => entry.durationMs);
    } else {
      allocatedDurations = entriesToPack.map((entry) =>
        Math.max(1, Math.floor((entry.durationMs * windowDurationMs) / totalDurationMs)),
      );
      let sumAlloc = allocatedDurations.reduce((a, b) => a + b, 0);
      while (sumAlloc > windowDurationMs) {
        let reduced = false;
        for (let i = 0; i < allocatedDurations.length && sumAlloc > windowDurationMs; i += 1) {
          if (allocatedDurations[i] > 1) {
            allocatedDurations[i] -= 1;
            sumAlloc -= 1;
            reduced = true;
          }
        }
        if (!reduced) {
          break;
        }
      }
    }

    const FIFTEEN_MIN_MS = 15 * 60 * 1000;
    const snapQuarterHour = windowDurationMs >= entriesToPack.length * FIFTEEN_MIN_MS;

    let packCursor = windowStartMs;
    finalPositions = entriesToPack.map((entry, idx) => {
      const remainingSlots = entriesToPack.length - idx - 1;
      const dur = allocatedDurations[idx];
      const newStart = packCursor;
      let newEnd: number;

      if (idx === entriesToPack.length - 1) {
        newEnd = windowEndMs;
      } else if (snapQuarterHour) {
        const minEnd = newStart + FIFTEEN_MIN_MS;
        const maxEnd = windowEndMs - remainingSlots * FIFTEEN_MIN_MS;
        const idealEnd = newStart + dur;
        const snappedEnd = Math.round(idealEnd / FIFTEEN_MIN_MS) * FIFTEEN_MIN_MS;
        newEnd = Math.min(maxEnd, Math.max(minEnd, snappedEnd));
      } else {
        newEnd = Math.min(windowEndMs, newStart + dur);
      }

      packCursor = newEnd;
      return { entry, newStart, newEnd };
    });
  }

  const repairedScheduleItems: WorkhorseOutput["scheduleItems"] = finalPositions.map(
    ({ entry, newStart, newEnd }) => {
      const wasModified =
        entry.changed ||
        newStart !== entry.origStartMs ||
        newEnd !== entry.origEndMs;

      return {
        ...entry.item,
        startTime: new Date(newStart).toISOString(),
        endTime: new Date(newEnd).toISOString(),
        wasFixedByCritic: entry.item.wasFixedByCritic || wasModified,
      };
    },
  );

  return {
    ...draft,
    budgetItems: repairedBudgetItems,
    scheduleItems: repairedScheduleItems,
  };
}

export function collectRepairDiffs(
  before: WorkhorseOutput,
  after: WorkhorseOutput,
): string[] {
  const diffs: string[] = [];
  const beforeBudgetMap = new Map(before.budgetItems.map((b) => [b.key, b]));
  for (const item of after.budgetItems) {
    const prev = beforeBudgetMap.get(item.key);
    if (prev && prev.plannedAmount !== item.plannedAmount) {
      diffs.push(
        `Budget "${item.itemName}": adjusted ₹${prev.plannedAmount.toLocaleString("en-IN")} → ₹${item.plannedAmount.toLocaleString("en-IN")}`,
      );
    }
  }

  if (before.scheduleItems.length !== after.scheduleItems.length) {
    diffs.push(
      `Schedule: consolidated ${before.scheduleItems.length} blocks → ${after.scheduleItems.length} blocks to fit event window`,
    );
  } else {
    const beforeScheduleMap = new Map(before.scheduleItems.map((s) => [s.key, s]));
    for (const item of after.scheduleItems) {
      const prev = beforeScheduleMap.get(item.key);
      if (prev && (prev.startTime !== item.startTime || prev.endTime !== item.endTime)) {
        diffs.push(`Schedule "${item.activity}": adjusted timing to fit bounds without overlap`);
      }
    }
  }

  return diffs;
}
