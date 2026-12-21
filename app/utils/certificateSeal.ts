import { MONOGRAM_PATH } from '~~/shared/constants/reme-wordmark'

// One engraving for paper, the guest's screen and the reception desk.
// All artwork is centred at the origin, inside a 200 × 200 square.
export const sealAngles = Array.from({ length: 32 }, (_, i) => (i * 180) / 32)
export const sealRings = [48, 52, 94, 98]

export function paintSeal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  foil: string | CanvasGradient
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 200, size / 200)
  ctx.strokeStyle = foil
  ctx.lineWidth = 0.64
  ctx.beginPath()
  for (const angle of sealAngles) {
    ctx.moveTo(91 * Math.cos((angle * Math.PI) / 180), 91 * Math.sin((angle * Math.PI) / 180))
    ctx.ellipse(0, 0, 91, 55, (angle * Math.PI) / 180, 0, Math.PI * 2)
  }
  for (const r of sealRings) {
    ctx.moveTo(r, 0)
    ctx.arc(0, 0, r, 0, Math.PI * 2)
  }
  ctx.stroke()
  ctx.scale(1.42, 1.42)
  ctx.translate(-44.8, -34.1)
  ctx.fillStyle = foil
  ctx.fill(new Path2D(MONOGRAM_PATH))
  ctx.restore()
}
