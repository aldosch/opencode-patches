import { describe, expect, test } from "bun:test"
import type { AssistantMessage, Part } from "@opencode-ai/sdk/v2"
import { activitySummary, formatStepsSummary, generatedTokens, isActivityPart } from "../../../src/routes/session/activity"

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

const failedTool = (id: string, start: number, end: number): Part =>
  ({ id, type: "tool", callID: id, tool: "bash", state: { status: "error", input: {}, error: "boom", time: { start, end } } }) as Part

const assistant = (id: string, output: number, reasoning: number): AssistantMessage =>
  ({ id, role: "assistant", tokens: { input: 0, output, reasoning, cache: { read: 0, write: 0 } } }) as AssistantMessage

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
    expect(activitySummary(parts)).toEqual({ count: 3, duration: 5000, tools: 1, failures: 0, thinking: 4500 })
  })

  test("counts tool failures separately", () => {
    const parts = [tool("t1", 2000, 2500), failedTool("t2", 3000, 3500)]
    expect(activitySummary(parts)).toEqual({ count: 2, duration: 1500, tools: 2, failures: 1, thinking: 0 })
  })

  test("falls back to zero when nothing has finished", () => {
    expect(activitySummary([reasoning("r1", 1000), tool("t1", 2000)])).toEqual({
      count: 2,
      duration: 0,
      tools: 1,
      failures: 0,
      thinking: 0,
    })
  })

  test("ignores todo blocks and text for count and span", () => {
    const parts = [tool("t1", 1000, 4000, "todowrite"), reasoning("r1", 2000, 3000)]
    expect(activitySummary(parts)).toEqual({ count: 1, duration: 1000, tools: 0, failures: 0, thinking: 1000 })
  })

  test("returns zero counts for an empty message", () => {
    expect(activitySummary([])).toEqual({ count: 0, duration: 0, tools: 0, failures: 0, thinking: 0 })
  })
})

describe("generatedTokens", () => {
  test("sums output and reasoning tokens across turn messages", () => {
    expect(generatedTokens([assistant("a1", 100, 200), assistant("a2", 50, 0)])).toBe(350)
  })

  test("returns zero for an empty turn", () => {
    expect(generatedTokens([])).toBe(0)
  })
})

describe("formatStepsSummary", () => {
  test("joins the interesting segments in order", () => {
    expect(
      formatStepsSummary({ count: 7, duration: 72_000, tools: 6, failures: 1, thinking: 8400 }, 2300),
    ).toBe("6 tools · 1 failed · 8.4s thinking · 2.3K tok · 1m 12s")
  })

  test("omits empty segments and pluralizes", () => {
    expect(formatStepsSummary({ count: 1, duration: 250, tools: 0, failures: 0, thinking: 250 }, 0)).toBe(
      "250ms thinking",
    )
    expect(formatStepsSummary({ count: 1, duration: 1000, tools: 1, failures: 0, thinking: 0 }, 0)).toBe(
      "1 tool · 1.0s",
    )
  })
})
