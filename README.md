# opencode — aldo's patches

patched build of [anomalyco/opencode](https://github.com/anomalyco/opencode) — custom tui patches rebased onto upstream tags.

the patch branch is [`aldo/patches-v2.2.6`](https://github.com/aldosch/opencode-patches/tree/aldo/patches-v2.2.6) (older ones archived as `-archive`), kept current with `oc-stage sync` → `oc-stage approve`.

**what's changed**

- `chrome` config block hides the logo, version, hints, and placeholder
- solid dialog backdrops (`backgroundSolid(mode)`) so the transparent theme never shows terminal noise
- sessions / commands / model / variants / mcp dialogs go fullscreen with the route unmounted behind
- prompt meta row removed — mode reads from the input border color, cursor is tinted, shell mode is accent, interrupt arms the border
- collapsed steps: each response is one accumulating count row that spins while streaming and settles into the final summary — left-click expands, right-click collapses
- home footer moves to the top and the prompt centers when the logo is hidden
- `opt+tab` / `opt+shift+tab` cycle sessions over pinned quick slots (`session.cycle.*`)
- build / plan show as ✓ / ✗ glyphs colored from `agent.*.color`; agent-colored spinner and logo
- group summaries open directionally — right-click collapses, left-click expands
- `chrome.location` hides the composer path label
- session tab bar off via upstream `tabs.mode: "off"` (which re-enables pinning)

everything else is upstream.
