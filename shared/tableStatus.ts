import type { TableLifecycleStatus } from "./types.ts";

export const TABLE_IDLE_MS = 5 * 60 * 1000; // 5 minutes with no players inside
export const TABLE_INACTIVE_MS = 24 * 60 * 60 * 1000; // 24 hours without any activity

function toMs(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function computeTableLifecycleStatus(
  input: {
    status?: string | null;
    createdAt: string | number;
    lastActivityAt?: string | number | null;
    emptySince?: string | number | null;
    connectedCount?: number;
    seatedCount?: number;
  },
  nowMs = Date.now()
): TableLifecycleStatus {
  if (input.status === "inactive" || input.status === "closed") {
    return "inactive";
  }

  const createdMs = toMs(input.createdAt) ?? nowMs;
  const lastActivityMs = toMs(input.lastActivityAt) ?? createdMs;

  if (nowMs - lastActivityMs > TABLE_INACTIVE_MS) {
    return "inactive";
  }

  let emptySinceMs = toMs(input.emptySince);
  if (emptySinceMs === null && (input.connectedCount ?? 0) === 0 && (input.seatedCount ?? 0) === 0) {
    emptySinceMs = lastActivityMs;
  }

  if (emptySinceMs !== null && nowMs - emptySinceMs > TABLE_IDLE_MS) {
    return "idle";
  }

  return "active";
}
