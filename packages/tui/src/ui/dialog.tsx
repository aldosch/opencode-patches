import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { batch, createContext, createEffect, onCleanup, Show, useContext, type JSX, type ParentProps } from "solid-js"
import { backgroundSolid, useTheme } from "../context/theme"
import { MouseButton, Renderable } from "@opentui/core"
import { createStore } from "solid-js/store"
import { useToast } from "./toast"
import { Flag } from "@opencode-ai/core/flag/flag"
import { useBindings, useOpencodeModeStack } from "../keymap"
import { useClipboard } from "../context/clipboard"
import { useRoute } from "../context/route"
import { usePluginRuntime } from "../plugin/runtime"
import { Header } from "../routes/session/header"
import { HomeSessionDestinationProvider } from "../routes/home/session-destination"

export function Dialog(
  props: ParentProps<{
    size?: "medium" | "large" | "xlarge" | "fullscreen"
    onClose: () => void
  }>,
) {
  const dimensions = useTerminalDimensions()
  const { theme, mode } = useTheme()
  const renderer = useRenderer()
  const route = useRoute()
  const pluginRuntime = usePluginRuntime()

  let dismiss = false
  const width = () => {
    if (props.size === "xlarge") return 116
    if (props.size === "large") return 88
    return 60
  }

  // The backdrop is opaque, so the route's top bar disappears with the rest of
  // the view behind it. Re-render it above the backdrop: same bar, same row.
  const keepBar = (e: { stopPropagation(): void }) => {
    if (renderer.getSelection()?.getSelectedText()) return
    e.stopPropagation()
  }

  const onMouseDown = () => {
    dismiss = !!renderer.getSelection()
  }
  const onMouseUp = () => {
    if (dismiss) {
      dismiss = false
      return
    }
    props.onClose?.()
  }
  const contentMouseUp = (e: { stopPropagation(): void }) => {
    // A selection release must bubble up to the copy-on-select handler in
    // DialogProvider; the dismiss flag keeps it from closing the dialog.
    if (renderer.getSelection()?.getSelectedText()) return
    dismiss = false
    e.stopPropagation()
  }

  // Solid runs this component once, so the size switch must be reactive: a
  // plain early return would freeze whatever size was current at mount.
  return (
    <Show
      when={props.size === "fullscreen"}
      fallback={
        <box
          onMouseDown={onMouseDown}
          onMouseUp={onMouseUp}
          width={dimensions().width}
          height={dimensions().height}
          position="absolute"
          zIndex={3000}
          left={0}
          top={0}
          backgroundColor={backgroundSolid(mode())}
          flexDirection="column"
        >
          <Show when={route.data.type === "session"}>
            <box width="100%" flexShrink={0} paddingLeft={2} paddingRight={2} onMouseUp={keepBar}>
              <Header />
            </box>
          </Show>
          <Show when={route.data.type === "home"}>
            <box width="100%" flexShrink={0} onMouseUp={keepBar}>
              <HomeSessionDestinationProvider>
                <pluginRuntime.Slot name="home_footer" mode="single_winner" />
              </HomeSessionDestinationProvider>
            </box>
          </Show>
          <box flexGrow={1} alignItems="center" paddingTop={dimensions().height / 4}>
            <box
              onMouseUp={contentMouseUp}
              width={width()}
              maxWidth={dimensions().width - 2}
              backgroundColor={theme.backgroundPanel}
              paddingTop={1}
            >
              {props.children}
            </box>
          </box>
        </box>
      }
    >
      <box
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        width={dimensions().width}
        height={dimensions().height}
        position="absolute"
        zIndex={3000}
        left={0}
        top={0}
        flexDirection="column"
      >
        <box
          flexGrow={1}
          flexDirection="column"
          paddingLeft={2}
          paddingRight={2}
          paddingTop={1}
          onMouseUp={contentMouseUp}
        >
          {props.children}
        </box>
      </box>
    </Show>
  )
}

function init() {
  const [store, setStore] = createStore({
    stack: [] as {
      element: JSX.Element
      onClose?: () => void
    }[],
    size: "medium" as "medium" | "large" | "xlarge" | "fullscreen",
  })

  const renderer = useRenderer()
  const modeStack = useOpencodeModeStack()

  createEffect(() => {
    if (store.stack.length === 0) return
    const popMode = modeStack.push("modal")
    onCleanup(popMode)
  })

  let focus: Renderable | null
  function refocus() {
    setTimeout(() => {
      if (!focus) return
      if (focus.isDestroyed) return
      function find(item: Renderable) {
        for (const child of item.getChildren()) {
          if (child === focus) return true
          if (find(child)) return true
        }
        return false
      }
      const found = find(renderer.root)
      if (!found) return
      focus.focus()
    }, 1)
  }

  useBindings(() => ({
    enabled: store.stack.length > 0 && !renderer.getSelection()?.getSelectedText(),
    bindings: [
      {
        key: "escape",
        desc: "Close dialog",
        group: "Dialog",
        cmd: () => {
          if (renderer.getSelection()) {
            renderer.clearSelection()
          }
          const current = store.stack.at(-1)
          current?.onClose?.()
          batch(() => {
            setStore("stack", store.stack.slice(0, -1))
            if (store.stack.length === 0) setStore("size", "medium")
          })
          refocus()
        },
      },
      {
        key: "ctrl+c",
        desc: "Close dialog",
        group: "Dialog",
        cmd: () => {
          if (renderer.getSelection()) {
            renderer.clearSelection()
          }
          const current = store.stack.at(-1)
          current?.onClose?.()
          batch(() => {
            setStore("stack", store.stack.slice(0, -1))
            if (store.stack.length === 0) setStore("size", "medium")
          })
          refocus()
        },
      },
    ],
  }))

  return {
    clear() {
      for (const item of store.stack) {
        if (item.onClose) item.onClose()
      }
      batch(() => {
        setStore("size", "medium")
        setStore("stack", [])
      })
      refocus()
    },
    replace(input: any, onClose?: () => void) {
      if (store.stack.length === 0) {
        focus = renderer.currentFocusedRenderable
        focus?.blur()
      }
      for (const item of store.stack) {
        if (item.onClose) item.onClose()
      }
      setStore("size", "medium")
      setStore("stack", [
        {
          element: input,
          onClose,
        },
      ])
    },
    get stack() {
      return store.stack
    },
    get size() {
      return store.size
    },
    setSize(size: "medium" | "large" | "xlarge" | "fullscreen") {
      setStore("size", size)
    },
  }
}

export type DialogContext = ReturnType<typeof init>

const ctx = createContext<DialogContext>()

export function DialogProvider(props: ParentProps) {
  const value = init()
  const renderer = useRenderer()
  const toast = useToast()
  const clipboard = useClipboard()

  function copySelection() {
    const text = renderer.getSelection()?.getSelectedText()
    if (!text || !clipboard.write) return false
    void clipboard.write(text).then(
      () => toast.show({ message: "Copied to clipboard", variant: "info" }),
      (error) => toast.error(error),
    )
    renderer.clearSelection()
    return true
  }

  return (
    <ctx.Provider value={value}>
      {props.children}
      <box
        position="absolute"
        zIndex={3000}
        onMouseDown={(evt: { button: number; preventDefault(): void; stopPropagation(): void }) => {
          if (!Flag.OPENCODE_EXPERIMENTAL_DISABLE_COPY_ON_SELECT) return
          if (evt.button !== MouseButton.RIGHT) return

          if (!copySelection()) return
          evt.preventDefault()
          evt.stopPropagation()
        }}
        onMouseUp={!Flag.OPENCODE_EXPERIMENTAL_DISABLE_COPY_ON_SELECT ? copySelection : undefined}
      >
        <Show when={value.stack.length}>
          <Dialog onClose={() => value.clear()} size={value.size}>
            {value.stack.at(-1)!.element}
          </Dialog>
        </Show>
      </box>
    </ctx.Provider>
  )
}

export function useDialog() {
  const value = useContext(ctx)
  if (!value) {
    throw new Error("useDialog must be used within a DialogProvider")
  }
  return value
}
