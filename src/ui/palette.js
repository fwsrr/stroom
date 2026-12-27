// Haalt drie kleuren uit een cover. Een zwart-wit cover geeft null: dan is er niks te kleuren.
export function pick(px) {
  const bins = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
  let colour = 0
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]]
    const max = Math.max(r, g, b)
    const d = max - Math.min(r, g, b)
    if (d < 14 || max < 36) continue
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    const w = (d / 255) ** 1.4 * (0.4 + max / 255)
    colour += w
    const bin = bins[Math.floor(h * 3) % 18]
    bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w
  }
  if (colour / (px.length / 4) < 0.02) return null
  const top = bins.map((b, i) => ({ ...b, i })).filter(b => b.w > 0).sort((a, b) => b.w - a.w)
  const far = (a, b) => Math.min(Math.abs(a.i - b.i), 18 - Math.abs(a.i - b.i))
  const one = top[0]
  const two = top.find(b => far(b, one) >= 2 && b.w > one.w * 0.12) || one
  const three = top.find(b => far(b, one) >= 2 && far(b, two) >= 2 && b.w > one.w * 0.08) || one
  const hex = b => `#${[b.r, b.g, b.b].map(v => Math.round(v / b.w).toString(16).padStart(2, '0')).join('')}`
  return [hex(two), hex(three), hex(one)]
}

export async function palette(url) {
  const r = await fetch(url)
  if (!r.ok) return null
  const img = await createImageBitmap(await r.blob())
  const c = new OffscreenCanvas(24, 36).getContext('2d')
  c.drawImage(img, 0, 0, 24, 36)
  img.close()
  return pick(c.getImageData(0, 0, 24, 36).data)
}
