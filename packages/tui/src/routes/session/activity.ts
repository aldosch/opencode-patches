import type { Part } from "@opencode-ai/sdk/v2"
import { Locale } from "../../util/locale"

export type ActivityDisplayMode = "steps" | "expanded"

// In "steps" mode every reasoning and tool part collapses into a single live
// line that swaps itself for the current step, then a one-line summary once
// the message finishes. Todo blocks stay visible: they are standing state,
// not steps.
export function isActivityPart(part: Part): boolean {
  return part.type === "reasoning" || (part.type === "tool" && part.tool !== "todowrite")
}

function partTime(part: Part): { start: number; end?: number } | undefined {
  if (part.type === "reasoning") return part.time
  if (part.type === "tool") return "time" in part.state ? part.state.time : undefined
  return undefined
}

export function activitySummary(parts: Part[]): { count: number; duration: number } {
  let count = 0
  let start = Infinity
  let end = -Infinity
  for (const part of parts) {
    if (!isActivityPart(part)) continue
    count++
    const time = partTime(part)
    if (!time) continue
    if (time.start < start) start = time.start
    if (time.end !== undefined && time.end > end) end = time.end
  }
  const duration = count > 0 && start !== Infinity && end > start ? end - start : 0
  return { count, duration }
}

export function formatStepsSummary(count: number, duration: number): string {
  const steps = `${count} step${count === 1 ? "" : "s"}`
  if (duration <= 0) return steps
  return `${steps} · ${Locale.duration(duration)}`
}
