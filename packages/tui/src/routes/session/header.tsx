import { createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import type { AssistantMessage } from "@opencode-ai/sdk/v2"
import { useDirectory } from "../../context/directory"
import { useRouteData } from "../../context/route"
import { useSync } from "../../context/sync"
import { useTheme } from "../../context/theme"
import { formatDuration } from "../../util/format"
import { Locale } from "../../util/locale"

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

export function Header() {
  const { theme } = useTheme()
  const sync = useSync()
  const route = useRouteData("session")
  const directory = useDirectory()

  const status = createMemo(() => sync.data.session_status?.[route.sessionID] ?? { type: "idle" as const })
  const busy = createMemo(() => status().type !== "idle")
  const retry = createMemo(() => {
    const s = status()
    return s.type === "retry" ? s : undefined
  })

  const [seconds, setSeconds] = createSignal(0)
  onMount(() => {
    const timer = setInterval(() => {
      const next = retry()?.next
      setSeconds(next ? Math.round((next - Date.now()) / 1000) : 0)
    }, 1000)
    onCleanup(() => clearInterval(timer))
  })

  const usage = createMemo(() => {
    const session = sync.session.get(route.sessionID)
    const msg = sync.data.message[route.sessionID] ?? []
    const last = msg.findLast((item): item is AssistantMessage => item.role === "assistant" && item.tokens.output > 0)
    if (!last) return

    const tokens =
      last.tokens.input + last.tokens.output + last.tokens.reasoning + last.tokens.cache.read + last.tokens.cache.write
    if (tokens <= 0) return

    const model = sync.data.provider.find((item) => item.id === last.providerID)?.models[last.modelID]
    const pct = model?.limit.context ? `${Math.round((tokens / model.limit.context) * 100)}%` : undefined
    const cost = session?.cost ?? 0
    return {
      context: pct ? `${Locale.number(tokens)} (${pct})` : Locale.number(tokens),
      cost: cost > 0 ? money.format(cost) : undefined,
    }
  })

  const title = createMemo(() => {
    const raw = sync.session.get(route.sessionID)?.title
    return raw ? Locale.truncate(raw, 50) : undefined
  })

  return (
    <box flexDirection="row" justifyContent="space-between" paddingTop={1} paddingLeft={1} flexShrink={0}>
      <box flexDirection="row" gap={1} flexShrink={0}>
        <text fg={theme.textMuted}>{directory()}</text>
        <Show when={title()}>
          {(t) => <text fg={theme.textMuted}>· {t()}</text>}
        </Show>
        <Show when={retry()}>
          {(r) => (
            <text fg={theme.warning}>
              retrying{seconds() > 0 ? ` in ${formatDuration(seconds())}` : ""} · attempt #{r().attempt}
            </text>
          )}
        </Show>
      </box>
      <Show when={usage()}>
        {(item) => (
          <text fg={theme.textMuted} wrapMode="none">
            {[item().context, item().cost].filter(Boolean).join(" · ")}
          </text>
        )}
      </Show>
    </box>
  )
}
