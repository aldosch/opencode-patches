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

export function activitySummary(parts: Part[]): {
  count: number
  duration: number
  tools: number
  failures: number
  thinking: number
} {
  let count = 0
  let tools = 0
  let failures = 0
  let thinking = 0
  let start = Infinity
  let end = -Infinity
  for (const part of parts) {
    if (!isActivityPart(part)) continue
    count++
    if (part.type === "tool") {
      tools++
      if (part.state.status === "error") failures++
    }
    if (part.type === "reasoning") {
      const stop = part.time.end ?? part.time.start
      thinking += Math.max(0, stop - part.time.start)
    }
    const time = partTime(part)
    if (!time) continue
    if (time.start < start) start = time.start
    if (time.end !== undefined && time.end > end) end = time.end
  }
  const duration = count > 0 && start !== Infinity && end > start ? end - start : 0
  return { count, duration, tools, failures, thinking }
}

export function formatStepsSummary(input: {
  count: number
  duration: number
  tools: number
  failures: number
  thinking: number
}): string {
  const segments: string[] = []
  if (input.tools > 0) segments.push(`${input.tools} tool${input.tools === 1 ? "" : "s"}`)
  if (input.failures > 0) segments.push(`${input.failures} failed`)
  if (input.thinking > 0) segments.push(`${Locale.duration(input.thinking)} thinking`)
  return segments.join(" · ")
}
