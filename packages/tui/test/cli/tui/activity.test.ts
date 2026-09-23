import { describe, expect, test } from "bun:test"
import type { Part } from "@opencode-ai/sdk/v2"
import { activitySummary, formatStepsSummary, isActivityPart } from "../../../src/routes/session/activity"

const reasoning = (id: string, start: number, end?: number): Part =>
  ({ id, type: "reasoning", text: "thinking", time: { start, end } }) as Part

const tool = (
  id: string,
  start: number,
  end?: number,
  name = "grep",
): Part =>
  ({
    id,
    type: "tool",
    callID: id,
    tool: name,
    state: end === undefined ? { status: "running", input: {}, time: { start } } : { status: "completed", input: {}, output: "", title: "", metadata: {}, time: { start, end } },
  }) as Part

describe("isActivityPart", () => {
  test("counts reasoning and tool parts as activity", () => {
    expect(isActivityPart(reasoning("r1", 0, 1))).toBe(true)
    expect(isActivityPart(tool("t1", 0, 1))).toBe(true)
  })

  test("excludes todo blocks, text, and non-rendered part types", () => {
    expect(isActivityPart(tool("t1", 0, 1, "todowrite"))).toBe(false)
    expect(isActivityPart({ id: "x", type: "text", text: "hi" } as Part)).toBe(false)
    expect(isActivityPart({ id: "x", type: "step-start" } as Part)).toBe(false)
  })
})

describe("activitySummary", () => {
  test("spans from the first activity start to the last activity end", () => {
    const parts = [reasoning("r1", 1000, 2000), tool("t1", 2000, 2500), reasoning("r2", 2500, 6000)]
    expect(activitySummary(parts)).toEqual({ count: 3, duration: 5000 })
  })

  test("falls back to zero when nothing has finished", () => {
    expect(activitySummary([reasoning("r1", 1000), tool("t1", 2000)])).toEqual({ count: 2, duration: 0 })
  })

  test("ignores todo blocks and text for count and span", () => {
    const parts = [tool("t1", 1000, 4000, "todowrite"), reasoning("r1", 2000, 3000)]
    expect(activitySummary(parts)).toEqual({ count: 1, duration: 1000 })
  })

  test("returns zero counts for an empty message", () => {
    expect(activitySummary([])).toEqual({ count: 0, duration: 0 })
  })
})

describe("formatStepsSummary", () => {
  test("pluralizes steps and appends the formatted duration", () => {
    expect(formatStepsSummary(14, 72_000)).toBe("14 steps · 1m 12s")
    expect(formatStepsSummary(1, 250)).toBe("1 step · 250ms")
  })

  test("omits the duration when there is none", () => {
    expect(formatStepsSummary(3, 0)).toBe("3 steps")
  })
})
