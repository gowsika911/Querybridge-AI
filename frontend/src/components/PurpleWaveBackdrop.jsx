import { useId } from 'react'

const WAVE_COUNT = 26
const WAVE_INDICES = Array.from({ length: WAVE_COUNT }, (_, i) => i)

const STAR_DUST = [
  { x: 180, y: 560, r: 1.5, o: 0.35 },
  { x: 340, y: 710, r: 1.8, o: 0.4 },
  { x: 510, y: 610, r: 1.4, o: 0.3 },
  { x: 650, y: 540, r: 1.7, o: 0.38 },
  { x: 760, y: 660, r: 1.5, o: 0.32 },
  { x: 890, y: 420, r: 1.4, o: 0.28 },
  { x: 1180, y: 310, r: 1.6, o: 0.28 },
  { x: 1320, y: 510, r: 1.5, o: 0.25 },
]

/**
 * Shared glowing lavender silk-wave backdrop for Deep Royal Purple showcase screens.
 */
export default function PurpleWaveBackdrop() {
  const gradId = useId()

  return (
    <div className="qb-wave-ambient" aria-hidden="true">
      <svg
        className="qb-wave-svg"
        viewBox="0 0 1440 820"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="82%" x2="100%" y2="30%">
            <stop offset="0%" stopColor="#8538E8" stopOpacity="0.16" />
            <stop offset="28%" stopColor="#A78BFA" stopOpacity="0.34" />
            <stop offset="52%" stopColor="#DDD6FE" stopOpacity="0.48" />
            <stop offset="76%" stopColor="#A78BFA" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#6929C4" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        <g>
          {WAVE_INDICES.map((i) => {
            const t = (i / (WAVE_COUNT - 1)) * 2 - 1
            const y0 = 735 + t * 92
            const c1y = 535 + t * 95
            const c2y = 745 + t * 40
            const py = 695 - t * 4
            const c3y = 645 - t * 48
            const c4y = 430 - t * 95
            const ey = 420 - t * 130
            const edgeWeight = 0.45 + 0.55 * Math.abs(t)

            return (
              <path
                key={i}
                d={`M -50 ${y0.toFixed(1)} C 180 ${c1y.toFixed(1)}, 430 ${c2y.toFixed(1)}, 590 ${py.toFixed(1)} C 750 ${c3y.toFixed(1)}, 990 ${c4y.toFixed(1)}, 1490 ${ey.toFixed(1)}`}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeOpacity={edgeWeight.toFixed(2)}
                strokeWidth="0.98"
              />
            )
          })}
        </g>

        <g>
          {STAR_DUST.map((d, idx) => (
            <circle key={idx} cx={d.x} cy={d.y} r={d.r} fill="#EDE9FE" fillOpacity={d.o} />
          ))}
        </g>
      </svg>
    </div>
  )
}
