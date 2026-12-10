import { expect, test } from "bun:test"
import { type Renderable, ScrollBoxRenderable } from "@opentui/core"
import { createAppFixture } from "./fixture/app"
import { directory, json } from "./fixture/tui-client"

const sessionID = "ses_wheel_navigation"
const location = { directory, project: { id: "project", directory, canonical: directory } }

// Enough turns to fill several viewports; the last turn carries the find match.
const messages = [
  ...Array.from({ length: 30 }, (_, index) => [
    {
      id: `user-${index}`,
      type: "user",
      text: `History prompt ${String(index).padStart(2, "0")}`,
      time: { created: index * 2 },
    },
    {
      id: `answer-${index}`,
      type: "assistant",
      agent: "build",
      model: { providerID: "demo", id: "model" },
      finish: "stop" as const,
      content: [{ type: "text", text: `History answer ${String(index).padStart(2, "0")}` }],
      time: { created: index * 2 + 1, completed: index * 2 + 2 },
    },
  ]).flat(),
  { id: "user-final", type: "user", text: "Tell me about the zebra migration", time: { created: 999 } },
  {
    id: "answer-final",
    type: "assistant",
    agent: "build",
    model: { providerID: "demo", id: "model" },
    finish: "stop" as const,
    content: [{ type: "text", text: "The zebra migration happens in spring." }],
    time: { created: 1000, completed: 1001 },
  },
]

const baseFetch = async (url: URL) => {
  if (url.pathname === `/api/session/${sessionID}`)
    return json({
      data: {
        id: sessionID,
        projectID: "project",
        title: "Wheel navigation",
        agent: "build",
        model: { providerID: "demo", id: "model" },
        location: { directory },
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 0, updated: 0 },
      },
    })
  if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: messages.toReversed(), cursor: {} })
  if (url.pathname === `/api/session/${sessionID}/inbox`) return json({ data: [] })
  if (url.pathname === "/api/agent")
    return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
  if (url.pathname === "/api/provider") return json({ location, data: [{ id: "demo", name: "Demo" }] })
  if (url.pathname === "/api/model")
    return json({ location, data: [{ id: "model", providerID: "demo", name: "Demo Model", variants: [] }] })
  return undefined
}

const findScroll = (root: Renderable): ScrollBoxRenderable | undefined =>
  root instanceof ScrollBoxRenderable && root.getRenderable("user-final")
    ? root
    : root.getChildren().map(findScroll).find(Boolean)

// A jump near the end of the transcript adds navigation slack below the last row
// so the target can align to the viewport's top. That slack must not outlive the
// navigation: the wheel would otherwise park the view past the last chat message,
// with sticky follow off and "Jump to latest" stuck on.
test("leaving a jump near the end returns the wheel to the honest bottom", async () => {
  await using app = await createAppFixture({
    width: 100,
    height: 30,
    args: { sessionID },
    config: { animations: false, tabs: { mode: "off" }, experimental: { "session-find": true } },
    fetch: baseFetch,
  })
  await app.ready
  await app.waitForFrame((frame) => frame.includes("History answer 29") && frame.includes("Demo Model"))
  await app.waitForVisualIdle({ quietFrames: 3 })
  const scroll = findScroll(app.renderer.root)
  if (!scroll) throw new Error("Session scrollbox not found")

  // Find a match that lives in the last viewport of the transcript.
  app.mockInput.pressKey("x", { ctrl: true })
  app.mockInput.pressKey("f")
  await app.waitForFrame((frame) => frame.includes("Find in session..."))
  await app.mockInput.typeText("zebra")
  await app.waitForVisualIdle({ quietFrames: 5 })

  // The wheel still moves the reader while Find is open, without dropping the
  // navigation Find needs to keep its match centered.
  for (let tick = 0; tick < 3; tick++) await app.mockMouse.scroll(scroll.viewport.x + 2, scroll.viewport.y + 2, "up")
  await app.waitForVisualIdle({ quietFrames: 5 })
  const beforeClose = scroll.scrollTop
  expect(beforeClose).toBeLessThan(scroll.scrollHeight - scroll.viewport.height)

  // Closing Find keeps the reader's place but clamps it into the range without
  // the navigation slack.
  app.mockInput.pressEscape()
  await app.waitForFrame((frame) => frame.includes("Demo Model"))
  await app.waitForVisualIdle({ quietFrames: 5 })
  expect(scroll.scrollTop).toBe(Math.min(beforeClose, Math.max(0, scroll.scrollHeight - scroll.viewport.height)))

  // Scrolling back down rests at the honest bottom: the last message at the
  // edge, sticky follow restored, and no "Jump to latest".
  for (let tick = 0; tick < 20; tick++) await app.mockMouse.scroll(scroll.viewport.x + 2, scroll.viewport.y + 2, "down")
  await app.waitForVisualIdle({ quietFrames: 5 })
  expect(scroll.scrollTop).toBe(Math.max(0, scroll.scrollHeight - scroll.viewport.height))
  const rest = app.captureCharFrame()
  expect(rest).toContain("zebra migration")
  expect(rest).not.toContain("Jump to latest")
}, 20000)
