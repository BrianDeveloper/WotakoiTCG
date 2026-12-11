import { useState } from 'react'

type MedalBadgeProps = {
  seriesName: string
  centerImageUrl: string | null
  primaryColor: string
  accentColor: string
  frameStyle?: 'classic' | 'ornate' | 'modern' | 'imperial' | 'epic' | 'neon'
  size?: 'sm' | 'md' | 'lg'
  earned?: boolean
  className?: string
}

const sizeStyles: Record<string, { medal: string; center: string }> = {
  sm: { medal: 'h-14 w-14', center: 'h-10 w-10' },
  md: { medal: 'h-20 w-20', center: 'h-14 w-14' },
  lg: { medal: 'h-28 w-28', center: 'h-20 w-20' },
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : { r: 124, g: 58, b: 237 }
}

function shadeColor(hex: string, percent: number): string {
  const { r, g, b } = hexToRgb(hex)
  const t = percent / 100
  const R = Math.round(255 + (r - 255) * t)
  const G = Math.round(255 + (g - 255) * t)
  const B = Math.round(255 + (b - 255) * t)
  return `rgb(${R},${G},${B})`
}

function generateRosettePath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number,
): string {
  let d = ''
  const angleStep = (2 * Math.PI) / points
  for (let i = 0; i < points; i++) {
    const outerAngle = i * angleStep - Math.PI / 2
    const innerAngle = outerAngle + angleStep / 2
    const ox = cx + outerR * Math.cos(outerAngle)
    const oy = cy + outerR * Math.sin(outerAngle)
    const ix = cx + innerR * Math.cos(innerAngle)
    const iy = cy + innerR * Math.sin(innerAngle)
    if (i === 0) d += `M ${ox} ${oy} `
    d += `L ${ix} ${iy} `
  }
  d += 'Z'
  return d
}

export function MedalBadge({
  seriesName,
  centerImageUrl,
  primaryColor,
  accentColor,
  frameStyle = 'classic',
  size = 'md',
  earned = true,
  className,
}: MedalBadgeProps) {
  const s = sizeStyles[size]
  const primaryShade = shadeColor(primaryColor, -20)
  const accentShade = shadeColor(accentColor, -20)

  const medalSize = size === 'sm' ? 80 : size === 'md' ? 110 : 150
  const centerSize = size === 'sm' ? 48 : size === 'md' ? 68 : 96
  const [imageFailed, setImageFailed] = useState(false)

  // Frame style modifiers
  const frameVariants: Record<string, { points: number; strokeWidth: number; innerOpacity: number }> = {
    classic: { points: 24, strokeWidth: 3, innerOpacity: 0.6 },
    ornate: { points: 36, strokeWidth: 4, innerOpacity: 0.8 },
    modern: { points: 16, strokeWidth: 2, innerOpacity: 0.4 },
    imperial: { points: 32, strokeWidth: 5, innerOpacity: 0.9 },
    epic: { points: 28, strokeWidth: 4, innerOpacity: 0.7 },
    neon: { points: 20, strokeWidth: 3, innerOpacity: 0.5 },
  }
  const variant = frameVariants[frameStyle] ?? frameVariants.classic

  return (
    <div
      className={`flex flex-col items-center gap-2 ${className ?? ''}`}
      style={{ opacity: earned ? 1 : 0.5 }}
    >
      <svg
        width={medalSize}
        height={medalSize + 40}
        viewBox={`0 0 ${medalSize} ${medalSize + 40}`}
        className="shrink-0"
        role="img"
        aria-label={`Medalla ${seriesName}`}
      >
        <defs>
          <linearGradient id="rosetta-ribbon-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={accentColor} />
            <stop offset="100%" stopColor={accentShade} />
          </linearGradient>
          <linearGradient id="rosetta-metal-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={primaryColor} />
            <stop offset="50%" stopColor={shadeColor(primaryColor, 30)} />
            <stop offset="100%" stopColor={primaryShade} />
          </linearGradient>
          <filter id="rosetta-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity="0.4" />
          </filter>
        </defs>

        {/* Cintas colgando debajo (swallow-tail) */}
        <g transform={`translate(${medalSize / 2 - 14}, ${medalSize / 2 + 8})`}>
          <path
            d="M 0 0 L -8 16 L -14 0 L -8 32 L 0 16 Z"
            fill="url(#rosetta-ribbon-gradient)"
            stroke={accentShade}
            strokeWidth="1.5"
            filter="url(#rosetta-shadow)"
          />
          <path
            d="M 0 0 L 8 16 L 14 0 L 8 32 L 0 16 Z"
            fill="url(#rosetta-ribbon-gradient)"
            stroke={accentShade}
            strokeWidth="1.5"
            filter="url(#rosetta-shadow)"
          />
        </g>

        {/* Sombra debajo del medallón */}
        <ellipse
          cx={medalSize / 2}
          cy={medalSize / 2 + 2}
          rx={medalSize / 2 - 4}
          ry={medalSize / 2 - 6}
          fill="rgba(0,0,0,0.35)"
          filter="url(#rosetta-shadow)"
        />

        {/* Medallón roseta plisada (borde exterior dentado/festoneado) */}
        <path
          d={generateRosettePath(medalSize / 2, medalSize / 2 + 8, medalSize / 2 - 10, medalSize / 2 - 18, variant.points)}
          fill="url(#rosetta-metal-gradient)"
          stroke={primaryColor}
          strokeWidth={variant.strokeWidth}
          filter="url(#rosetta-shadow)"
        />

        {/* Anillo interior concéntrico */}
        <path
          d={generateRosettePath(medalSize / 2, medalSize / 2 + 8, medalSize / 2 - 24, medalSize / 2 - 30, 16)}
          fill="none"
          stroke={shadeColor(primaryColor, 40)}
          strokeWidth="2"
        />

        {/* Anillo interior sólido */}
        <circle
          cx={medalSize / 2}
          cy={medalSize / 2 + 8}
          r={medalSize / 2 - 34}
          fill="none"
          stroke={primaryColor}
          strokeWidth="2"
          opacity={variant.innerOpacity}
        />

        {/* Centro circular - fondo oscuro por si falla la imagen */}
        <circle
          cx={medalSize / 2}
          cy={medalSize / 2 + 8}
          r={centerSize / 2}
          clipPath="url(#center-clip)"
          fill="#0b0d13"
        />

        <clipPath id="center-clip">
          <circle cx={medalSize / 2} cy={medalSize / 2 + 8} r={centerSize / 2} />
        </clipPath>

        {centerImageUrl && !imageFailed ? (
          <image
            href={centerImageUrl}
            x={medalSize / 2 - centerSize / 2}
            y={medalSize / 2 + 8 - centerSize / 2}
            width={centerSize}
            height={centerSize}
            clipPath="url(#center-clip)"
            preserveAspectRatio="xMidYMid slice"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <text
            x={medalSize / 2}
            y={medalSize / 2 + 8 + centerSize / 10}
            fontFamily="system-ui, sans-serif"
            fontSize={Math.max(8, centerSize / 6)}
            fontWeight="900"
            fill={shadeColor(primaryColor, -30)}
            textAnchor="middle"
            letter-spacing="2"
          >
            {seriesName.slice(0, 2).toUpperCase()}
          </text>
        )}
      </svg>

      <p className="text-[10px] font-black uppercase tracking-wider text-white truncate w-full text-center">
        {seriesName}
      </p>
    </div>
  )
}
