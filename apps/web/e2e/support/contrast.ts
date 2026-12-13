import type { Locator } from "@playwright/test"

/**
 * WCAG 2 contrast of an element's text against what is painted behind it.
 *
 * Computed colors can come back as oklch(), so each one is painted on a canvas to read sRGB.
 * Translucent backgrounds (a badge's bg-destructive/10) are composited over every ancestor
 * background up to the first opaque one, then over white if none is.
 */
export function textContrast(element: Locator): Promise<number> {
  return element.evaluate((node) => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    const rgba = (color: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const over = (top: number[], bottom: number[]) => top.slice(0, 3).map((c, i) => c * top[3] + bottom[i] * (1 - top[3]))

    const layers: [number, number, number, number][] = []
    for (let el: Element | null = node; el !== null; el = el.parentElement) {
      const layer = rgba(getComputedStyle(el).backgroundColor)
      if (layer[3] > 0) layers.push(layer)
      if (layer[3] === 1) break
    }
    let background = [255, 255, 255]
    for (const layer of layers.reverse()) background = over(layer, background)
    const text = over(rgba(getComputedStyle(node).color), background)

    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((c) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const [hi, lo] = [luminance(text), luminance(background)].sort((a, b) => b - a)
    return (hi + 0.05) / (lo + 0.05)
  })
}
