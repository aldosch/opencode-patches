import type { SessionMessageInfo } from "@opencode/client"
import { activitySummary, busyDetail, busyLabel, isActive, type Item } from "./activity-summary"
import { visitEntries } from "./anchor-view"
import { groupRefs, instructionPaths, type PartRef, type SessionRow } from "./grouping/session"
import { resolvePart } from "./rows"

export type StepSummaryLevel = "collapsed" | "counts" | "expanded"

export type StepSummaryInfo = {
  key: string
  label: string
  /** How much of the response the summary reveals: the counts, the steps, or neither. */
  level: StepSummaryLevel
  /** Something in the response is still running; the summary row spins while collapsed. */
  active: boolean
  /** What the running step is working on, shown under the collapsed summary while it runs. */
  detail?: string
  /** The response's assistant steps, in order; the summary row reads model, timing, and cost from them. */
  messages: readonly string[]
}

export type StepPlan = {
  /** Absolute row indices hidden by the collapsed-steps view. */
  hidden: ReadonlySet<number>
  /** Group rows rendered without their own header because the response summary is expanded. */
  bare: ReadonlySet<number>
  /** Row index where the response's summary row renders -> the collapsed count summary. */
  summary: ReadonlyMap<number, StepSummaryInfo>
}

/**
 * Collapsed-steps plan (low verbosity): one row stands in for a whole response.
 * While it streams, the row sits where the first step began and accumulates the
 * live counts, spinning while something runs; once the response answers, the
 * counts tuck away until the summary is clicked. `expanded` marks responses
 * whose full detail is revealed again.
 */
export function planStepCollapse(
  rows: readonly SessionRow[],
  message: (messageID: string) => SessionMessageInfo | undefined,
  levelOf: (key: string) => StepSummaryLevel,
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
    // The row renders where the first step began, so it never moves as steps come and go.
    const anchor = segment.find((index) => rows[index].type === "group" || narrated(index))
    if (anchor === undefined) return
    const key = turnKey(rows, segment)
    const stored = levelOf(key)
    const open = stored === "expanded"
    const answered = segment.some((index) => rows[index].type === "assistant-footer")
    if (!open) {
      for (const index of groups) if (index !== anchor) hidden.add(index)
      for (const index of segment) {
        if (index === anchor || !narrated(index)) continue
        hidden.add(index)
      }
      // Mid-response notices are activity noise under the tucked-away summary: background
      // task completions and instructions updates. Error notices stay visible.
      for (const index of segment) {
        const row = rows[index]
        if (row.type !== "message") continue
        const item = message(row.messageID)
        if (item?.type === "system") {
          hidden.add(index)
          continue
        }
        if (item?.type !== "synthetic") continue
        const source = item.metadata?.source
        if (source !== "shell" && source !== "codemode") continue
        hidden.add(index)
      }
    } else {
      // The summary replaces the step headers: groups render their content only.
      for (const index of groups) bare.add(index)
    }
    // The summary row carries the response's meta collapsed, and shows it above the steps
    // expanded, so the footer would repeat it. Keep the footer when it has notices, such as an error.
    for (const index of segment) {
      const row = rows[index]
      if (row.type !== "assistant-footer") continue
      const item = message(row.messageID)
      if (item?.type !== "assistant" || item.error) continue
      hidden.add(index)
    }
    // "Still working" is the last step's completion, not the footer row: steps that end
    // tool-calls or with an unknown finish never render one, even after the turn settles.
    // Between steps nothing is actively running, yet the turn streams on, so the two
    // signals merge into one working state.
    const ids = responseMessages(rows, segment, message)
    const lastID = ids.at(-1)
    const lastItem = lastID ? message(lastID) : undefined
    const streaming = lastItem?.type === "assistant" && lastItem.time.completed === undefined
    const count = turnSummary(rows, groups, message, answered)
    if (count.label === "" && !count.active && !streaming) return
    const active = count.active || streaming
    summary.set(anchor, {
      key,
      label: count.label,
      // A response still streaming (or with running work) always shows its counts; a
      // settled one starts tucked away until its summary is clicked.
      level: active && stored === "collapsed" ? "counts" : stored,
      active,
      detail: count.detail,
      messages: ids,
    })
  }
  rows.forEach((row, index) => {
    if (row.type !== "message") return
    // Mid-response notices (instructions updates, subagent completions, errors)
    // belong to the running response; only a user prompt starts a new one. An
    // unresolved row keeps the old split-everything behavior while history loads.
    const item = message(row.messageID)
    if (item !== undefined && item.type !== "user") return
    flush(index)
  })
  flush(rows.length)
  return { hidden, bare, summary }
}

/** One count summary for every step group of the response, in the established activity vocabulary. */
function turnSummary(
  rows: readonly SessionRow[],
  groups: readonly number[],
  message: (messageID: string) => SessionMessageInfo | undefined,
  closed: boolean,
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
  const result = activitySummary(items, files.size, closed)
  const current = items.findLast((item) => isActive(item, closed))
  return {
    label: result.label || (current ? busyLabel(current.part) : ""),
    active: result.active,
    detail: current && result.active ? busyDetail(current.part) : undefined,
  }
}

/** The response's assistant steps, in transcript order, collected from the segment's groups and narrated parts. */
function responseMessages(
  rows: readonly SessionRow[],
  segment: readonly number[],
  message: (messageID: string) => SessionMessageInfo | undefined,
) {
  const ids: string[] = []
  const seen = new Set<string>()
  const collect = (messageID: string) => {
    if (seen.has(messageID)) return
    if (message(messageID)?.type !== "assistant") return
    seen.add(messageID)
    ids.push(messageID)
  }
  for (const index of segment) {
    const row = rows[index]
    if (row.type === "group") groupRefs(row, true).forEach((ref) => collect(ref.messageID))
    if (row.type === "part") collect(row.ref.messageID)
  }
  return ids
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
