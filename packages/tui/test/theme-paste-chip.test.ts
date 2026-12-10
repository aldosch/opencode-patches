import { expect, test } from "bun:test"
import type { RGBA } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { generateSyntax, migrateV1NewDesigns, resolveThemeDocument, type ThemeV1Json } from "@opencode/theme/tui"

const builtIn = (await Bun.file(
  new URL("../src/theme/assets/opencode.json", import.meta.url),
).json()) as ThemeV1Json

function withTransparentPage(source: ThemeV1Json): ThemeV1Json {
  return { ...source, theme: { ...source.theme, background: "transparent" } }
}

function relativeLuminance(color: RGBA) {
  const channel = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

function contrast(a: RGBA, b: RGBA) {
  const [high, low] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

function tokens(source: ThemeV1Json, mode: "dark" | "light") {
  return resolveThemeDocument(migrateV1NewDesigns(source), mode)
}

test("paste chip text keeps the page color when the page is opaque", async () => {
  await using setup = await createTestRenderer({ width: 10, height: 2 })
  for (const mode of ["dark", "light"] as const) {
    const theme = tokens(builtIn, mode)
    const style = generateSyntax(theme, setup.renderer.nativeScene)
    try {
      const chip = style.getStyle("extmark.paste")
      expect(chip?.fg?.equals(theme.background.base)).toBe(true)
      expect(chip?.bg?.equals(theme.text.feedback.warning.base)).toBe(true)
    } finally {
      style.destroy()
    }
  }
})

test.each(["dark", "light"] as const)(
  "paste chip text contrasts with the chip background on a transparent page (%s)",
  async (mode) => {
    await using setup = await createTestRenderer({ width: 10, height: 2 })
    const theme = tokens(withTransparentPage(builtIn), mode)
    const style = generateSyntax(theme, setup.renderer.nativeScene)
    try {
      const chip = style.getStyle("extmark.paste")
      expect(chip?.fg).toBeDefined()
      expect(chip?.bg?.equals(theme.text.feedback.warning.base)).toBe(true)
      // White text on the light warning yellow resolved to about 1.1:1 and was unreadable.
      expect(contrast(chip!.fg!, chip!.bg!)).toBeGreaterThanOrEqual(3)
    } finally {
      style.destroy()
    }
  },
)
