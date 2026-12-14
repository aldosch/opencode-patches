import { createMemo, Show } from "solid-js"
import { withTimestampedFallback } from "@opencode/util/session-title-fallback"
import { useConfig } from "../config"
import { useData } from "../context/data"
import { useTheme } from "../context/theme"
import { contextUsage } from "../util/session"

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

export function SessionHeader(props: { sessionID: string }) {
  const config = useConfig().data
  const data = useData()
  const theme = useTheme()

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
  const cost = createMemo(() => data.session.cost(props.sessionID))

  return (
    <Show when={config.chrome?.session_header !== false}>
      <box width="100%" height={1} flexShrink={0} flexDirection="row" gap={2} paddingLeft={2} paddingRight={2}>
        <text fg={theme.text.muted} wrapMode="none" truncate flexGrow={1} flexShrink={1} textAlign="center">
          {title()}
        </text>
        <Show when={contextLabel()}>{(label) => <text fg={theme.text.muted}>{label()}</text>}</Show>
        <text fg={theme.text.muted}>{money.format(cost())}</text>
      </box>
    </Show>
  )
}
