import { expect, test } from "bun:test"
import { MouseButton } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { Effect, FileSystem } from "effect"
import { Global } from "@opencode/util/global"
import type { SessionMessageInfo } from "@opencode/client"
import { createEventStream, createFetch, directory, json } from "./fixture/tui-client"
import { tmpdir } from "./fixture/fixture"
import { activitySymbols } from "../src/routes/session/activity-summary"

// Count labels render as "<symbol> <count>"; the glyph comes from the Nerd Font set, which
// the test renderer (no fallback fonts) draws as a blank column.
const count = (symbol: string, n: number) => `${symbol} ${n}`
const thought = (n: number) => count(activitySymbols.thought, n)
const command = (n: number) => count(activitySymbols.command, n)

type Setup = Awaited<ReturnType<typeof createTestRenderer>>

const session = {
  id: "ses_activity_anchor",
  title: "Activity anchor",
  projectID: "proj_test",
  location: { directory },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
}
const model = { providerID: "fixture", id: "fixture" }
// Turn N runs N + 2 commands, so every Low summary label is unique.
const messages: SessionMessageInfo[] = Array.from({ length: 6 }, (_, turn) => [
  { type: "user" as const, id: `user-${turn}`, text: `Turn ${turn} prompt`, time: { created: turn * 10 } },
  {
    type: "assistant" as const,
    id: `assistant-${turn}`,
    agent: "build",
    model,
    finish: "stop" as const,
    time: { created: turn * 10 + 1, completed: turn * 10 + 3 },
    content: [
      ...Array.from({ length: turn + 2 }, (_, index) => ({
        type: "tool" as const,
        id: `shell-${turn}-${index}`,
        name: "shell",
        time: { created: turn * 10 + 1, completed: turn * 10 + 2 },
        state: {
          status: "completed" as const,
          input: { command: `echo turn ${turn} step ${index}` },
          content: [{ type: "text" as const, text: `turn ${turn} step ${index} output` }] as [
            { type: "text"; text: string },
          ],
          metadata: {},
        },
      })),
      { type: "text" as const, text: `Turn ${turn} answer` },
    ],
  },
]).flat()
// A turn still running its commands, so its summary ends the transcript.
const running: SessionMessageInfo[] = [
  { type: "user", id: "user-running", text: "Running prompt", time: { created: 100 } },
  {
    type: "assistant",
    id: "assistant-running",
    agent: "build",
    model,
    time: { created: 101 },
    content: Array.from({ length: 1 }, (_, index) => ({
      type: "tool" as const,
      id: `shell-running-${index}`,
      name: "shell",
      time: { created: 101, completed: 102 },
      state: {
        status: "completed" as const,
        input: { command: `echo running step ${index}` },
        content: [{ type: "text" as const, text: `running step ${index} output` }] as [{ type: "text"; text: string }],
        metadata: {},
      },
    })),
  },
]
// A streaming turn with two step groups separated by narration: the row must
// accumulate both into one line instead of rendering a row per step.
const streaming: SessionMessageInfo[] = [
  { type: "user", id: "user-streaming", text: "Streaming prompt", time: { created: 200 } },
  {
    type: "assistant",
    id: "assistant-streaming",
    agent: "build",
    model,
    time: { created: 201 },
    content: [
      {
        type: "reasoning" as const,
        text: "Checking the source data first",
        time: { created: 201, completed: 202 },
      },
      { type: "text" as const, text: "Streaming narration that should stay hidden" },
      ...Array.from({ length: 2 }, (_, index) => ({
        type: "tool" as const,
        id: `shell-streaming-${index}`,
        name: "shell",
        time: { created: 203 + index, completed: 204 + index },
        state: {
          status: "completed" as const,
          input: { command: `echo streaming step ${index}` },
          content: [{ type: "text" as const, text: `streaming step ${index} output` }] as [
            { type: "text"; text: string },
          ],
          metadata: {},
        },
      })),
    ],
  },
]

// One turn whose expanded commands are taller than the viewport, while its summary fits.
const tall: SessionMessageInfo[] = [
  { type: "user", id: "user-tall", text: "Tall prompt", time: { created: 200 } },
  {
    type: "assistant",
    id: "assistant-tall",
    agent: "build",
    model,
    finish: "stop",
    time: { created: 201, completed: 203 },
    content: [
      ...Array.from({ length: 24 }, (_, index) => ({
        type: "tool" as const,
        id: `shell-tall-${index}`,
        name: "shell",
        time: { created: 201, completed: 202 },
        state: {
          status: "completed" as const,
          input: { command: `echo tall step ${index}` },
          content: [{ type: "text" as const, text: `tall step ${index} output` }] as [{ type: "text"; text: string }],
          metadata: {},
        },
      })),
      { type: "text" as const, text: "Tall answer" },
    ],
  },
]

async function withSession(run: (setup: Setup) => Promise<void>, history = messages, wait?: string) {
  await using state = await tmpdir()
  const setup = await createTestRenderer({ width: 100, height: 30, kittyKeyboard: true, targetFps: 240, maxFps: 1000 })
  await setup.renderer.setupTerminal()
  setup.renderer.start()
  const calls = createFetch((url) => {
    if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
    if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
    if (url.pathname === `/api/session/${session.id}/message`) return json({ data: history.toReversed(), cursor: {} })
    if (url.pathname === `/api/session/${session.id}/inbox` || url.pathname === `/api/session/${session.id}/permission`)
      return json({ data: [] })
  }, createEventStream())
  const server = Bun.serve({ port: 0, idleTimeout: 0, fetch: (request) => calls.fetch(request) })
  const { run: runApp } = await import("../src/app")
  const ready = Promise.withResolvers<void>()
  const task = Effect.runPromise(
    runApp({
      app: { name: "test", version: "test", channel: "test" },
      server: { endpoint: { url: server.url.toString() } },
      config: {
        get: async () => ({ animations: false, tabs: { enabled: false }, session: { verbosity: "low" } }),
        update: async () => ({}),
      },
      packages: { prepare: async () => ({ directory: "" }) },
      args: { sessionID: session.id },
      terminalHandoff: async () => ({ renderer: setup.renderer, mode: "dark", complete: ready.resolve }),
      log: () => {},
    }).pipe(Effect.provide(Global.layerWith({ state: state.path })), Effect.provide(FileSystem.layerNoop({}))),
  )
  try {
    await Promise.race([ready.promise, task])
    await setup.waitForFrame((frame) =>
      frame.includes(wait ?? (history === messages ? "Turn 5 answer" : history === tall ? "Tall answer" : command(1))),
    )
    await setup.waitForVisualIdle({ quietFrames: 3 })
    await run(setup)
  } finally {
    setup.renderer.destroy()
    await task
    await server.stop()
  }
}

const lines = (frame: string) => frame.split("\n")
const rowOf = (frame: string, label: string) => lines(frame).findIndex((line) => line.includes(label))

test("a completed response tucks its counts away behind the summary", async () => {
  await withSession(async (setup) => {
    const frame = setup.captureCharFrame()
    // The visible responses keep their answer and one settled summary each…
    expect(frame).toContain("Turn 5 answer")
    expect(frame).toContain("3ms")
    // …with the counts and step detail tucked away.
    expect(frame).not.toContain(command(7))
    expect(frame).not.toContain("echo turn 5 step")
  })
}, 20000)

test("a summary click shows the counts, a second drill into the steps, right-click backs out", async () => {
  // Two short responses fit the viewport, so no scrolling shifts rows under the clicks.
  await withSession(
    async (setup) => {
      // The settled summaries all read alike, so find turn 1's through its answer.
      const answerRow = rowOf(setup.captureCharFrame(), "Turn 1 answer")
      expect(answerRow).toBeGreaterThan(0)
      const clickSummary = async (button?: Parameters<typeof setup.mockMouse.click>[2]) => {
        setup.renderer.clearSelection()
        await setup.mockMouse.click(8, rowOf(setup.captureCharFrame(), "Turn 1 answer") - 2, button)
        await setup.waitForVisualIdle({ quietFrames: 3 })
      }
      // First click: the model and the counts appear, the steps stay hidden.
      await clickSummary()
      const counts = setup.captureCharFrame()
      expect(counts).toContain("fixture/fixture")
      expect(counts).toContain(command(3))
      expect(counts).not.toContain("echo turn 1 step 0")
      // Second click: the full step detail drills in, with the meta above it.
      await clickSummary()
      const expanded = setup.captureCharFrame()
      expect(expanded).toContain(`fixture/fixture  ${command(3)}`)
      expect(expanded).toContain("echo turn 1 step 0")
      // Right-click backs out one level at a time; the steps pushed the answer down, so
      // this click lands through the summary's own meta line.
      setup.renderer.clearSelection()
      await setup.mockMouse.click(8, rowOf(expanded, `fixture/fixture  ${command(3)}`), MouseButton.RIGHT)
      await setup.waitForVisualIdle({ quietFrames: 3 })
      const countsAgain = setup.captureCharFrame()
      expect(countsAgain).toContain(command(3))
      expect(countsAgain).not.toContain("echo turn 1 step 0")
      await clickSummary(MouseButton.RIGHT)
      const collapsed = setup.captureCharFrame()
      expect(collapsed).not.toContain(command(3))
      expect(collapsed).toContain("3ms")
    },
    messages.slice(0, 4),
    "Turn 1 answer",
  )
}, 20000)

// A system notice (instructions reload) lands mid-response; the response must
// still get one summary row covering the steps on both sides of it.
const notices: SessionMessageInfo[] = [
  { type: "user", id: "user-notice", text: "Notice prompt", time: { created: 300 } },
  {
    type: "assistant",
    id: "assistant-notice-a",
    agent: "build",
    model,
    time: { created: 301 },
    content: [
      {
        type: "reasoning" as const,
        text: "Thinking before the reload",
        time: { created: 301, completed: 302 },
      },
      {
        type: "tool" as const,
        id: "shell-notice-a",
        name: "shell",
        time: { created: 302, completed: 303 },
        state: {
          status: "completed" as const,
          input: { command: "echo notice step a" },
          content: [{ type: "text" as const, text: "notice step a output" }] as [{ type: "text"; text: string }],
          metadata: {},
        },
      },
    ],
  },
  {
    type: "system" as const,
    id: "system-notice",
    text: "",
    description: "Instructions updated: core/codemode",
    time: { created: 304 },
  },
  {
    type: "synthetic" as const,
    id: "synthetic-shell",
    text: "",
    description: `fish -c "oc-stage sync" 2>&1 | tail -3`,
    metadata: { source: "shell", state: "completed" },
    time: { created: 304 },
  },
  {
    type: "assistant",
    id: "assistant-notice-b",
    agent: "build",
    model,
    finish: "stop" as const,
    time: { created: 305, completed: 308 },
    content: [
      {
        type: "reasoning" as const,
        text: "Thinking after the reload",
        time: { created: 305, completed: 306 },
      },
      {
        type: "tool" as const,
        id: "shell-notice-b",
        name: "shell",
        time: { created: 306, completed: 307 },
        state: {
          status: "completed" as const,
          input: { command: "echo notice step b" },
          content: [{ type: "text" as const, text: "notice step b output" }] as [{ type: "text"; text: string }],
          metadata: {},
        },
      },
      { type: "text" as const, text: "Notice answer" },
    ],
  },
]

test("a streaming response accumulates its steps into one row", async () => {
  await withSession(
    async (setup) => {
      const frame = setup.captureCharFrame()
      // One row carries both steps; the narration between them stays hidden.
      const row = lines(frame).find((line) => line.includes(command(2)))
      expect(row).toBeDefined()
      expect(row).toContain(thought(1))
      expect(frame).not.toContain("Streaming narration")
      expect(frame).not.toContain("echo streaming step 0")
    },
    [...messages, ...streaming],
    command(2),
  )
}, 20000)

test("a mid-response notice does not split the summary row", async () => {
  await withSession(
    async (setup) => {
      // The counts are tucked away while settled; a click reveals them once, for the
      // whole response — a split would show one pair per half instead.
      const answerRow = rowOf(setup.captureCharFrame(), "Notice answer")
      expect(answerRow).toBeGreaterThan(0)
      setup.renderer.clearSelection()
      await setup.mockMouse.click(8, answerRow - 2)
      await setup.waitForVisualIdle({ quietFrames: 3 })
      const frame = setup.captureCharFrame()
      // The steps on both sides of the notice share one summary row…
      expect(frame.split(`${thought(2)}  ${command(2)}`).length - 1).toBe(1)
      expect(frame).not.toContain(`${thought(1)}  ${command(1)}`)
      // …and the notices themselves stay hidden while collapsed.
      expect(frame).not.toContain("Instructions updated: core/codemode")
      expect(frame).not.toContain("Shell finished")
      expect(frame).toContain("Notice answer")
    },
    [...messages, ...notices],
    "Notice answer",
  )
}, 20000)

test("the running response keeps its current step and opens it in place", async () => {
  await withSession(
    async (setup) => {
      const row = rowOf(setup.captureCharFrame(), command(1))
      expect(row).toBeGreaterThan(0)
      setup.renderer.clearSelection()
      await setup.mockMouse.click(8, row)
      await setup.waitForVisualIdle({ quietFrames: 3 })
      const expanded = setup.captureCharFrame()
      expect(expanded).toContain("running step 0 output")

      setup.renderer.clearSelection()
      await setup.mockMouse.click(8, rowOf(expanded, command(1)), MouseButton.RIGHT)
      await setup.waitForVisualIdle({ quietFrames: 3 })
      const collapsed = setup.captureCharFrame()
      expect(collapsed).toContain(command(1))
      expect(collapsed).not.toContain("running step 0 output")
    },
    [...messages, ...running],
  )
}, 20000)

// A streaming turn whose latest command is still running: the collapsed summary
// must show what the agent is working on under the counts.
const streamingRunning: SessionMessageInfo[] = [
  { type: "user", id: "user-streaming-run", text: "Streaming running prompt", time: { created: 400 } },
  {
    type: "assistant",
    id: "assistant-streaming-run",
    agent: "build",
    model,
    time: { created: 401 },
    content: [
      {
        type: "tool" as const,
        id: "shell-run-0",
        name: "shell",
        time: { created: 401, completed: 402 },
        state: {
          status: "completed" as const,
          input: { command: "echo finished step" },
          content: [{ type: "text" as const, text: "done" }] as [{ type: "text"; text: string }],
          metadata: {},
        },
      },
      {
        type: "tool" as const,
        id: "shell-run-1",
        name: "shell",
        time: { created: 402 },
        state: {
          status: "running" as const,
          input: { command: "portless web pnpm dev" },
          metadata: {},
        },
      },
    ],
  },
]

test("a running step shows its command under the count summary", async () => {
  await withSession(
    async (setup) => {
      const frame = setup.captureCharFrame()
      // The finished work counts, and the running command shows under the summary
      // instead of hiding inside the collapsed steps.
      expect(frame).toContain(command(1))
      expect(frame).toContain("portless web pnpm dev")
      // The running command is the summary's detail line, not an expanded step row.
      const rows = frame.split("\n").filter((line) => line.includes("portless web pnpm dev"))
      expect(rows.length).toBe(1)
    },
    [...messages, ...streamingRunning],
    "portless web pnpm dev",
  )
}, 20000)

test("collapsing details that no longer overflow hides Jump to latest", async () => {
  await withSession(async (setup) => {
    const label = command(24)
    const clickAt = (row: number, button?: Parameters<typeof setup.mockMouse.click>[2]) => {
      // A second click on the same cell within 500ms would select a word instead.
      setup.renderer.clearSelection()
      return setup.mockMouse.click(8, row, button)
    }
    const summaryRow = () => rowOf(setup.captureCharFrame(), "Tall answer") - 2
    expect(setup.captureCharFrame()).not.toContain("Jump to latest")

    // Two left-clicks: the counts, then the full step detail. The waits between must outlast
    // the 500ms multi-click window, or the second click reads as a word selection.
    await clickAt(summaryRow())
    await setup.waitForFrame((frame) => frame.includes(label))
    await Bun.sleep(600)
    await clickAt(summaryRow())
    await setup.waitForFrame((frame) => frame.includes(label) && frame.includes("echo tall step 0"))
    await Array.from({ length: 10 }).reduce<Promise<void>>(
      (previous) => previous.then(() => setup.mockMouse.scroll(30, 10, "up")),
      Promise.resolve(),
    )
    await setup.waitForFrame((frame) => frame.includes("Tall prompt") && frame.includes("Jump to latest"))

    // Right-click backs out one level at a time: the steps, then the counts.
    await clickAt(rowOf(setup.captureCharFrame(), label), MouseButton.RIGHT)
    await setup.waitForFrame(
      (frame) => frame.includes(`3ms  fixture/fixture  ${label}`) && frame.includes("Tall answer"),
    )
    await clickAt(summaryRow(), MouseButton.RIGHT)
    await setup.waitForFrame((frame) => frame.includes("Tall answer") && !frame.includes(label))
    await setup.waitForFrame((frame) => !frame.includes("Jump to latest"))
  }, tall)
}, 20000)
