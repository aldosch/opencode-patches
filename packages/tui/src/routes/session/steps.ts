import type { SessionMessageInfo } from "@opencode/client"
import { activitySummary, type Item } from "./activity-summary"
import { visitEntries } from "./anchor-view"
import { groupRefs, instructionPaths, type PartRef, type SessionRow } from "./grouping/session"
import { resolvePart } from "./rows"

export type StepSummaryInfo = {
  key: string
  label: string
  expanded: boolean
}

export type StepPlan = {
  /** Absolute row indices hidden by the collapsed-steps view. */
  hidden: ReadonlySet<number>
  /** Group rows rendered without their own header because the response summary is expanded. */
  bare: ReadonlySet<number>
  /** Assistant-footer row index -> the collapsed count summary for its response. */
  summary: ReadonlyMap<number, StepSummaryInfo>
}

/**
 * Collapsed-steps plan (low verbosity): inside one response, a step summary and
 * its narration hide as soon as the next step starts, and an answered response
 * keeps only its final answer plus one count summary where its first hidden
 * step was. `expanded` marks responses whose full detail is revealed again.
 */
export function planStepCollapse(
  rows: readonly SessionRow[],
  message: (messageID: string) => SessionMessageInfo | undefined,
  expanded: (key: string) => boolean,
): StepPlan {
  const hidden = new Set<number>()
  const bare = new Set<number>()
  const summary = new Map<number, StepSummaryInfo>()
  // A response is the run of rows that follows a standalone message row (a user
  // prompt, system notice, error) until the next one.
  let start = 0
  const flush = (end: number) => {
    const segment: number[] = []
    for (let index = start; index < end; index++) segment.push(index)
    start = end + 1
    const groups = segment.filter((index) => rows[index].type === "group")
    if (groups.length === 0) return
    const narrated = (index: number) =>
      rows[index].type === "part" && /^text:\d+$/.test(rows[index].ref.partID) && groups.some((group) => group > index)
    // The summary renders where the first hidden step was, so expansion opens
    // below it like every other disclosure.
    const anchor = segment.find((index) => rows[index].type === "group" || narrated(index))
    if (anchor === undefined) return
    const key = turnKey(rows, segment)
    const open = expanded(key)
    const footer = segment.filter((index) => rows[index].type === "assistant-footer").at(-1)
    const answered = footer !== undefined
    if (!open) {
      const last = groups.at(-1)!
      for (const index of groups) if ((index !== last || answered) && index !== anchor) hidden.add(index)
      for (const index of segment) {
        if (index === anchor || !narrated(index)) continue
        hidden.add(index)
      }
    } else {
      // The summary replaces the step headers: groups render their content only.
      for (const index of groups) bare.add(index)
    }
    if (footer === undefined) return
    summary.set(anchor, { key, label: turnSummary(rows, groups, message).label, expanded: open })
  }
  rows.forEach((row, index) => {
    if (row.type === "message") flush(index)
  })
  flush(rows.length)
  return { hidden, bare, summary }
}

/** One count summary for every step group of the response, in the established activity vocabulary. */
function turnSummary(
  rows: readonly SessionRow[],
  groups: readonly number[],
  message: (messageID: string) => SessionMessageInfo | undefined,
) {
  const items: Item[] = []
  const files = new Set<string>()
  const pending: PartRef[] = []
  for (const index of groups) {
    const row = rows[index]
    if (row.type !== "group") continue
    if (row.kind === "exploration" || row.kind === "activity") pending.push(...row.pending)
    visitEntries(row.children, (entry) => {
      if (entry.type === "message") instructionPaths(message(entry.messageID)).forEach((path) => files.add(path))
      if (entry.type !== "part") return
      if (pending.some((ref) => ref.messageID === entry.ref.messageID && ref.partID === entry.ref.partID)) return
      const item = message(entry.ref.messageID)
      if (item?.type !== "assistant") return
      const part = resolvePart(item, entry.ref.partID)
      if (part?.type === "reasoning" || part?.type === "tool") items.push({ message: item, part })
    })
  }
  return activitySummary(items, files.size, true)
}

function turnKey(rows: readonly SessionRow[], segment: readonly number[]) {
  const row = rows[segment[0]]
  switch (row.type) {
    case "part":
      return `part:${row.ref.messageID}:${row.ref.partID}`
    case "group":
      return `group:${groupRefs(row)[0]?.messageID ?? segment[0]}`
    case "message":
    case "assistant-footer":
      return `row:${row.messageID}`
    case "compaction-queued":
      return `row:${row.inboxID}`
    case "turn-usage":
      return `row:${row.messageIDs[0]}`
    default:
      return row satisfies never
  }
}
