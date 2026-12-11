interface BarcodeSvgProps {
  code: string;
  height?: number;
  className?: string;
}

export function BarcodeSvg({ code, height = 42, className = '' }: BarcodeSvgProps) {
  const clean = code.replace(/[^A-Za-z0-9-]/g, '') || '890100100000';
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4;

  // Start guard
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });
  cursor += 5;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    const w1 = (ch % 3) + 1;
    const g1 = ((ch >> 2) % 2) + 1.5;
    const w2 = ((ch >> 3) % 2) + 1.5;
    const g2 = ((ch >> 4) % 3) + 1.5;

    bars.push({ x: cursor, w: w1 });
    cursor += w1 + g1;
    bars.push({ x: cursor, w: w2 });
    cursor += w2 + g2;
  }

  // End guard
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });
  cursor += 6;

  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <svg
        viewBox={`0 0 ${cursor} ${height}`}
        className="w-full max-w-[220px] h-auto"
        role="img"
        aria-label={`Barcode ${clean}`}
      >
        {bars.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={0}
            width={bar.w}
            height={height}
            fill="currentColor"
          />
        ))}
      </svg>
      <span className="mt-1 font-mono text-[11px] tracking-[0.18em] text-slate-700 tabular-nums">
        {clean}
      </span>
    </div>
  );
}
