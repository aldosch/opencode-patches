import { createMemo, createSignal, Match, Show, Switch } from "solid-js"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { BoxRenderable, measureEditText } from "@opentui/core"
import { withTimestampedFallback } from "@opencode/util/session-title-fallback"
import { useConfig } from "../config"
import { useData } from "../context/data"
import { useTheme } from "../context/theme"
import { contextUsage } from "../util/session"

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

// Side padding, aligned with the transcript's text edge, and clearance between the side
// info and a centered title.
const PAD = 3
const GAP = 3

export function SessionHeader(props: { sessionID: string }) {
  const config = useConfig().data
  const data = useData()
  const theme = useTheme()
  const renderer = useRenderer()
  const dimensions = useTerminalDimensions()
  const [width, setWidth] = createSignal(dimensions().width)
  const measure = (value: string) => measureEditText(value, { widthMethod: renderer.widthMethod })

  const session = createMemo(() => data.session.get(props.sessionID))
  const title = createMemo(() => {
    const value = session()
    if (!value) return
    return withTimestampedFallback(value)
  })
  const usage = createMemo(() =>
    contextUsage(
      data.session.message.list(props.sessionID),
      data.location.model.list(session()?.location),
      session()?.revert?.messageID,
    ),
  )
  const contextLabel = createMemo(() => {
    const percent = usage()?.percent
    return percent === undefined ? undefined : `${percent}%`
  })
  const cost = createMemo(() => money.format(data.session.cost(props.sessionID)))
  // Context health: warning as the window fills, error once it is nearly spent.
  const contextColor = createMemo(() => {
    const percent = usage()?.percent
    if (percent === undefined) return theme.text.muted
    if (percent >= 90) return theme.text.feedback.error.base
    if (percent >= 80) return theme.text.feedback.warning.base
    return theme.text.muted
  })

  // Three zones when the title fits centered between the side info with clearance on both
  // sides. Otherwise the title sits left and the stats join on the right, dropping the
  // percent first, then the stats entirely — the title always wins the space.
  const wide = createMemo(() => {
    const name = measure(title() ?? "")
    const label = contextLabel()
    const side = Math.max(label ? measure(label) : 0, measure(cost()))
    if (width() - 2 * (side + PAD + GAP) >= name + 4) return { side }
  })
  const narrow = createMemo(() => {
    if (wide()) return
    const name = measure(title() ?? "")
    const stats = [contextLabel(), cost()].filter((value) => value !== undefined).join(" · ")
    if (name + measure(stats) + 2 * PAD + 2 <= width()) return { stats }
    if (name + measure(cost()) + 2 * PAD + 2 <= width()) return { stats: cost() }
  })

  return (
    <Show when={config.chrome?.session_header !== false}>
      <box
        width="100%"
        height={1}
        flexShrink={0}
        position="relative"
        paddingBottom={1}
        onSizeChange={function (this: BoxRenderable) {
          setWidth(this.width)
        }}
      >
        <Switch>
          <Match when={wide()}>
            {(size) => (
              <>
                <box
                  width="100%"
                  height={1}
                  flexDirection="row"
                  justifyContent="space-between"
                  paddingLeft={PAD}
                  paddingRight={PAD}
                >
                  <text fg={contextColor()}>{contextLabel() ?? ""}</text>
                  <text fg={theme.text.muted}>{cost()}</text>
                </box>
                <box
                  position="absolute"
                  top={0}
                  height={1}
                  left={PAD + size().side + GAP}
                  right={PAD + size().side + GAP}
                  flexDirection="row"
                >
                  <text fg={theme.text.muted} wrapMode="none" truncate flexGrow={1} flexShrink={1} textAlign="center">
                    {title()}
                  </text>
                </box>
              </>
            )}
          </Match>
          <Match when={narrow()}>
            {(info) => (
              <box width="100%" height={1} flexDirection="row" gap={2} paddingLeft={PAD} paddingRight={PAD}>
                <text fg={theme.text.muted} wrapMode="none" truncate flexGrow={1} flexShrink={1}>
                  {title()}
                </text>
                <text fg={theme.text.muted} flexShrink={0}>
                  {info().stats}
                </text>
              </box>
            )}
          </Match>
          <Match when={true}>
            <box width="100%" height={1} paddingLeft={PAD} paddingRight={PAD}>
              <text fg={theme.text.muted} wrapMode="none" truncate>
                {title()}
              </text>
            </box>
          </Match>
        </Switch>
      </box>
    </Show>
  )
}
