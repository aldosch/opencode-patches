import type { TuiPlugin, TuiPluginApi } from "@opencode-ai/plugin/tui"
import type { BuiltinTuiPlugin } from "../builtins"
import { createMemo, createSignal, Match, onCleanup, onMount, Show, Switch } from "solid-js"
import { abbreviateHome } from "../../runtime"
import { useTuiPaths } from "../../context/runtime"
import { useLocal } from "../../context/local"
import { useHomeSessionDestination } from "../../routes/home/session-destination"

const id = "internal:home-footer"

function Directory(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current
  const destination = useHomeSessionDestination()
  const paths = useTuiPaths()
  const dir = createMemo(() => {
    const selected = destination?.destination()
    if (!selected || selected.type === "new") return
    const out = abbreviateHome(selected.directory, paths.home)
    const branch =
      selected.directory === (props.api.state.path.directory || paths.cwd) ? props.api.state.vcs?.branch : undefined
    if (branch) return out + ":" + branch
    return out
  })

  return <Show when={dir()}>{(value) => <text fg={theme().textMuted}>{value()}</text>}</Show>
}

function Model(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current
  const local = useLocal()

  return (
    <Show when={local.model.current()}>
      <box flexShrink={0}>
        <text fg={theme().textMuted}>{local.model.parsed().model}</text>
      </box>
    </Show>
  )
}

function Status(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current
  const list = createMemo(() => props.api.state.mcp())
  const toolsOn = createMemo(() => props.api.tuiConfig.chrome?.tools_count === true)
  const has = createMemo(() => list().length > 0)
  const err = createMemo(() => list().some((item) => item.status === "failed"))
  const mcp = createMemo(() => list().filter((item) => item.status === "connected").length)

  const [tools, setTools] = createSignal<number | undefined>(undefined)

  const refresh = () => {
    props.api.client.tool
      .ids()
      .then((res) => setTools(Array.isArray(res.data) ? res.data.length : undefined))
      .catch(() => setTools(undefined))
  }

  onMount(() => {
    refresh()
    const timer = setInterval(refresh, 10000)
    onCleanup(() => clearInterval(timer))
  })

  return (
    <Show when={has() || toolsOn()}>
      <box flexShrink={0}>
        <text fg={theme().textMuted}>
          {mcp()}
          <Show when={toolsOn()}>
            <span style={{ fg: theme().textMuted }}> / {tools() ?? "–"}</span>
          </Show>
          <Switch>
            <Match when={err()}>
              <span style={{ fg: theme().error }}> ⊙</span>
            </Match>
            <Match when={true}>
              <span style={{ fg: mcp() > 0 ? theme().success : theme().textMuted }}> ⊙</span>
            </Match>
          </Switch>
        </text>
      </box>
    </Show>
  )
}

function Version(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current

  return (
    <Show when={props.api.tuiConfig.chrome?.version !== false}>
      <box flexShrink={0}>
        <text fg={theme().textMuted}>{props.api.app.version}</text>
      </box>
    </Show>
  )
}

function View(props: { api: TuiPluginApi }) {
  return (
    <box
      width="100%"
      paddingTop={1}
      paddingBottom={1}
      paddingLeft={2}
      paddingRight={2}
      flexDirection="row"
      flexShrink={0}
      gap={2}
    >
      <Directory api={props.api} />
      <box flexGrow={1} />
      <Model api={props.api} />
      <Status api={props.api} />
      <Version api={props.api} />
    </box>
  )
}

const tui: TuiPlugin = async (api) => {
  api.slots.register({
    order: 100,
    slots: {
      home_footer() {
        return <View api={api} />
      },
    },
  })
}

const plugin: BuiltinTuiPlugin = {
  id,
  tui,
}

export default plugin
