import {
  attributeInteraction,
  faAtDose,
  interactionStatus,
  interpretCombinationIndex,
  nearestCiRow,
  type InteractionStatus,
  type MedianEffectFit,
  type SynergyPoint,
  type SynergyResult,
} from "../lib/synergy";

export type SynergyArm = {
  name: string;
  color: string;
  kind: "agent" | "mixture";
  points: SynergyPoint[];
  fit: MedianEffectFit | null;
};

type PanelStyle = {
  width: number;
  height: number;
  tickFontSize: number;
  axisTitleFontSize: number;
  pointSize: number;
  pointOpacity: number;
};

const margin = { top: 60, right: 34, bottom: 70, left: 80 };
const SYNERGY_COLOR = "#2f8f83";
const ANTAGONISM_COLOR = "#c46a3b";
// Solid pale tints are used instead of fill opacity so exports render them identically.
const SYNERGY_TINT = "#e4f2ef";
const ANTAGONISM_TINT = "#f9ece4";
const BAND_TINT = "#d5d9e0";

function formatValue(value: number, digits = 3) {
  if (!Number.isFinite(value)) return "—";
  if (value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 100000)) {
    return value.toExponential(2);
  }
  return String(Number(value.toPrecision(digits)));
}

function niceTicks(min: number, max: number, count = 5) {
  const span = max - min || 1;
  const rawStep = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalised = rawStep / magnitude;
  const step = (normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10) * magnitude;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-9; value += step) {
    ticks.push(Number(value.toPrecision(12)));
  }
  return ticks;
}

function logTicks(minLog: number, maxLog: number, multipliers = [1, 2, 5]) {
  const ticks: number[] = [];
  for (let exponent = Math.floor(minLog); exponent <= Math.ceil(maxLog); exponent += 1) {
    multipliers.forEach((multiplier) => {
      const value = multiplier * 10 ** exponent;
      const position = Math.log10(value);
      if (position >= minLog - 1e-9 && position <= maxLog + 1e-9) ticks.push(value);
    });
  }
  return ticks;
}

function scale(domainMin: number, domainMax: number, rangeMin: number, rangeMax: number) {
  const span = domainMax - domainMin || 1;
  return (value: number) => rangeMin + ((value - domainMin) / span) * (rangeMax - rangeMin);
}

function PanelFrame({
  style,
  title,
  xLabel,
  yLabel,
  subtitle,
  children,
}: {
  style: PanelStyle;
  title: string;
  subtitle?: React.ReactNode;
  xLabel: string;
  yLabel: string;
  children: React.ReactNode;
}) {
  const { width, height, axisTitleFontSize } = style;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={title}
      className="max-w-full"
      style={{ fontFamily: "inherit" }}
    >
      <rect width={width} height={height} fill="#ffffff" />
      <text x={margin.left} y={20} fontSize={axisTitleFontSize + 1} fontWeight={700} fill="#111827">
        {title}
      </text>
      {subtitle ? (
        <text x={margin.left} y={40} fontSize={style.tickFontSize - 1} fill="#6b7280">
          {subtitle}
        </text>
      ) : null}
      {children}
      <text
        x={(margin.left + width - margin.right) / 2}
        y={height - 14}
        textAnchor="middle"
        fontSize={axisTitleFontSize}
        fill="#111827"
      >
        {xLabel}
      </text>
      <text
        transform={`translate(22 ${(margin.top + height - margin.bottom) / 2}) rotate(-90)`}
        textAnchor="middle"
        fontSize={axisTitleFontSize}
        fill="#111827"
      >
        {yLabel}
      </text>
    </svg>
  );
}

function Axes({ style }: { style: PanelStyle }) {
  const { width, height } = style;
  return (
    <>
      <line x1={margin.left} x2={margin.left} y1={margin.top} y2={height - margin.bottom} stroke="#111827" />
      <line x1={margin.left} x2={width - margin.right} y1={height - margin.bottom} y2={height - margin.bottom} stroke="#111827" />
    </>
  );
}

function DoseEffectPanel({
  arms,
  result,
  style,
  doseLabel,
}: {
  arms: SynergyArm[];
  result: SynergyResult;
  style: PanelStyle;
  doseLabel: string;
}) {
  const { width, height, tickFontSize, pointSize, pointOpacity } = style;
  const allPoints = arms.flatMap((arm) => arm.points).filter((point) => point.dose > 0);
  const logs = allPoints.map((point) => Math.log10(point.dose));
  const minLog = Math.min(...logs) - 0.15;
  const maxLog = Math.max(...logs) + 0.15;
  const faValues = allPoints.map((point) => point.fa);
  const yMin = Math.min(0, ...faValues) - 0.03;
  const yMax = Math.max(1, ...faValues) + 0.03;
  const x = scale(minLog, maxLog, margin.left, width - margin.right);
  const y = scale(yMin, yMax, height - margin.bottom, margin.top);
  const xTicks = logTicks(minLog, maxLog);
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const samples = (from: number, to: number) =>
    Array.from({ length: 80 }, (_, index) => 10 ** (Math.log10(from) + ((Math.log10(to) - Math.log10(from)) * index) / 79));
  const curve = (fit: MedianEffectFit, predict: (dose: number) => number) =>
    samples(fit.minDose / 1.4, fit.maxDose * 1.4)
      .map((dose, index) => `${index ? "L" : "M"}${x(Math.log10(dose))},${y(predict(dose))}`)
      .join(" ");
  const mixtureArm = arms.find((arm) => arm.kind === "mixture" && arm.name === `${result.mixture.name} (mixture)`);
  const agentFits = result.agents.map((agent) => agent.fit);
  const expectedCurve = (() => {
    if (!mixtureArm?.fit) return "";
    const shares = result.agents.map((agent) => agent.share);
    return samples(mixtureArm.fit.minDose / 1.4, mixtureArm.fit.maxDose * 1.4)
      .map((dose, index) => {
        let unaffected = 1;
        agentFits.forEach((fit, agentIndex) => {
          if (fit) unaffected *= 1 - faAtDose(fit, shares[agentIndex] * dose);
        });
        return `${index ? "L" : "M"}${x(Math.log10(dose))},${y(1 - unaffected)}`;
      })
      .join(" ");
  })();
  const legendX = margin.left + 14;
  const legendEntries = [
    ...arms.map((arm) => ({ label: arm.name, color: arm.color, dashed: arm.kind === "mixture" && arms.length > 3 })),
    { label: `Bliss expected (${result.mixture.name})`, color: "#111827", dashed: true },
  ];
  return (
    <PanelFrame style={style} title="Dose–effect curves" xLabel={doseLabel} yLabel="Fraction affected">
      <Axes style={style} />
      {yTicks.map((tick) => (
        <g key={`y-${tick}`}>
          <line x1={margin.left - 5} x2={margin.left} y1={y(tick)} y2={y(tick)} stroke="#111827" />
          <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} stroke="#e5e7eb" strokeDasharray="3 4" />
          <text x={margin.left - 9} y={y(tick)} textAnchor="end" dominantBaseline="central" fontSize={tickFontSize} fill="#374151">{tick}</text>
        </g>
      ))}
      {xTicks.map((tick) => (
        <g key={`x-${tick}`}>
          <line x1={x(Math.log10(tick))} x2={x(Math.log10(tick))} y1={height - margin.bottom} y2={height - margin.bottom + 5} stroke="#111827" />
          <text x={x(Math.log10(tick))} y={height - margin.bottom + 22} textAnchor="middle" fontSize={tickFontSize} fill="#374151">{formatValue(tick, 3)}</text>
        </g>
      ))}
      {arms.map((arm) => (
        <g key={arm.name}>
          {arm.fit ? (
            <path d={curve(arm.fit, (dose) => faAtDose(arm.fit as MedianEffectFit, dose))} fill="none" stroke={arm.color} strokeWidth={2.4} strokeDasharray={arm.kind === "mixture" && arms.length > 3 ? "8 4" : undefined} />
          ) : null}
          {arm.points
            .filter((point) => point.dose > 0 && Number.isFinite(point.fa))
            .map((point, index) => (
              <circle
                key={index}
                cx={x(Math.log10(point.dose))}
                cy={y(point.fa)}
                r={Math.max(2.5, pointSize / 2)}
                fill={arm.color}
                fillOpacity={pointOpacity / 100}
                stroke="#ffffff"
                strokeWidth={0.8}
              />
            ))}
        </g>
      ))}
      {expectedCurve ? <path d={expectedCurve} fill="none" stroke="#111827" strokeWidth={1.8} strokeDasharray="6 5" /> : null}
      {legendEntries.map((entry, index) => (
        <g key={entry.label} transform={`translate(${legendX} ${margin.top + 14 + index * 18})`}>
          <line x1={0} x2={22} y1={0} y2={0} stroke={entry.color} strokeWidth={2.4} strokeDasharray={entry.dashed ? "6 4" : undefined} />
          <text x={28} y={0} dominantBaseline="central" fontSize={tickFontSize - 1} fill="#374151">{entry.label}</text>
        </g>
      ))}
    </PanelFrame>
  );
}

function CombinationIndexPanel({
  result,
  style,
  selectedFa,
}: {
  result: SynergyResult;
  style: PanelStyle;
  selectedFa: number;
}) {
  const { width, height, tickFontSize, pointSize } = style;
  const rows = result.ci.filter((row) => Number.isFinite(row.ci) && row.ci > 0);
  const bounds = rows.flatMap((row) => [row.ci, row.lo, row.hi]).filter((value) => Number.isFinite(value) && value > 0);
  const minLog = Math.min(Math.log10(0.1), ...bounds.map((value) => Math.log10(value))) - 0.05;
  const maxLog = Math.max(Math.log10(10), ...bounds.map((value) => Math.log10(value))) + 0.05;
  const clampedMin = Math.max(minLog, -2);
  const clampedMax = Math.min(maxLog, 2);
  const x = scale(0, 1, margin.left, width - margin.right);
  const y = scale(clampedMin, clampedMax, height - margin.bottom, margin.top);
  const clampLog = (value: number) => Math.min(clampedMax, Math.max(clampedMin, Math.log10(value)));
  const yTicks = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100].filter(
    (tick) => Math.log10(tick) >= clampedMin - 1e-9 && Math.log10(tick) <= clampedMax + 1e-9,
  );
  const band = rows.filter((row) => Number.isFinite(row.lo) && Number.isFinite(row.hi));
  const bandPath = band.length
    ? `M${band.map((row) => `${x(row.fa)},${y(clampLog(row.hi))}`).join(" L")} L${[...band]
        .reverse()
        .map((row) => `${x(row.fa)},${y(clampLog(row.lo))}`)
        .join(" L")} Z`
    : "";
  const linePath = rows.map((row, index) => `${index ? "L" : "M"}${x(row.fa)},${y(clampLog(row.ci))}`).join(" ");
  return (
    <PanelFrame
      style={style}
      title="Combination index (Loewe) vs effect level"
      xLabel="Fraction affected (Fa)"
      yLabel="Combination index (CI, log scale)"
      subtitle="Open markers: beyond the tested dose range. Grey band: 95% bootstrap interval."
    >
      <rect x={margin.left} y={y(0)} width={width - margin.left - margin.right} height={Math.max(0, y(clampedMin) - y(0))} fill={SYNERGY_TINT} />
      <rect x={margin.left} y={y(clampedMax)} width={width - margin.left - margin.right} height={Math.max(0, y(0) - y(clampedMax))} fill={ANTAGONISM_TINT} />
      <Axes style={style} />
      {yTicks.map((tick) => (
        <g key={`y-${tick}`}>
          <line x1={margin.left - 5} x2={margin.left} y1={y(Math.log10(tick))} y2={y(Math.log10(tick))} stroke="#111827" />
          <text x={margin.left - 9} y={y(Math.log10(tick))} textAnchor="end" dominantBaseline="central" fontSize={tickFontSize} fill="#374151">{tick}</text>
        </g>
      ))}
      {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
        <g key={`x-${tick}`}>
          <line x1={x(tick)} x2={x(tick)} y1={height - margin.bottom} y2={height - margin.bottom + 5} stroke="#111827" />
          <text x={x(tick)} y={height - margin.bottom + 22} textAnchor="middle" fontSize={tickFontSize} fill="#374151">{tick}</text>
        </g>
      ))}
      <line x1={margin.left} x2={width - margin.right} y1={y(0)} y2={y(0)} stroke="#111827" strokeDasharray="6 4" />
      {bandPath ? <path d={bandPath} fill={BAND_TINT} /> : null}
      <line x1={x(selectedFa)} x2={x(selectedFa)} y1={margin.top} y2={height - margin.bottom} stroke="#9ca3af" strokeDasharray="2 4" />
      <path d={linePath} fill="none" stroke="#111827" strokeWidth={2.2} />
      {rows.map((row) => (
        <circle
          key={row.fa}
          cx={x(row.fa)}
          cy={y(clampLog(row.ci))}
          r={Math.max(3, pointSize / 2)}
          fill={row.extrapolated ? "#ffffff" : "#111827"}
          stroke="#111827"
          strokeWidth={1.4}
        >
          <title>{`Fa ${row.fa}: CI ${formatValue(row.ci)} (${formatValue(row.lo)}–${formatValue(row.hi)}), ${interpretCombinationIndex(row.ci)}${row.extrapolated ? ", extrapolated beyond tested doses" : ""}`}</title>
        </circle>
      ))}
      <text x={width - margin.right - 6} y={y(0) - 8} textAnchor="end" fontSize={tickFontSize - 1} fill={ANTAGONISM_COLOR} fontWeight={700}>Antagonism (CI &gt; 1)</text>
      <text x={width - margin.right - 6} y={y(0) + 16} textAnchor="end" fontSize={tickFontSize - 1} fill={SYNERGY_COLOR} fontWeight={700}>Synergy (CI &lt; 1)</text>
    </PanelFrame>
  );
}

function BlissPanel({ result, style, doseLabel }: { result: SynergyResult; style: PanelStyle; doseLabel: string }) {
  const { width, height, tickFontSize } = style;
  const rows = result.bliss;
  const values = rows.flatMap((row) => [row.delta, row.lo, row.hi]).filter(Number.isFinite);
  const lowest = Math.min(0, ...values);
  const highest = Math.max(0, ...values);
  const pad = (highest - lowest || 0.2) * 0.1;
  const y = scale(lowest - pad, highest + pad, height - margin.bottom, margin.top);
  const slot = (width - margin.left - margin.right) / Math.max(rows.length, 1);
  const labels = rows.map((row) => formatValue(row.dose, 3));
  const rotate = Math.max(...labels.map((label) => label.length), 0) * tickFontSize * 0.6 + 8 > slot;
  const ticks = niceTicks(lowest - pad, highest + pad, 5);
  return (
    <PanelFrame
      style={style}
      title="Excess over Bliss independence"
      xLabel={`Total mixture dose (${doseLabel})`}
      yLabel="Observed − expected effect"
      subtitle={
        <>
          <tspan fill={SYNERGY_COLOR} fontWeight={700}>Above 0: synergy</tspan>
          {"  ·  "}
          <tspan fill={ANTAGONISM_COLOR} fontWeight={700}>Below 0: antagonism</tspan>
          {"  ·  bars show 95% bootstrap intervals"}
        </>
      }
    >
      <Axes style={style} />
      {ticks.map((tick) => (
        <g key={`y-${tick}`}>
          <line x1={margin.left - 5} x2={margin.left} y1={y(tick)} y2={y(tick)} stroke="#111827" />
          <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} stroke="#f3f4f6" />
          <text x={margin.left - 9} y={y(tick)} textAnchor="end" dominantBaseline="central" fontSize={tickFontSize} fill="#374151">{formatValue(tick, 2)}</text>
        </g>
      ))}
      <line x1={margin.left} x2={width - margin.right} y1={y(0)} y2={y(0)} stroke="#111827" />
      {rows.map((row, index) => {
        const center = margin.left + slot * (index + 0.5);
        const barWidth = Math.min(46, slot * 0.6);
        const positive = row.delta >= 0;
        const color = positive ? SYNERGY_COLOR : ANTAGONISM_COLOR;
        return (
          <g key={row.dose}>
            <rect
              x={center - barWidth / 2}
              y={Math.min(y(0), y(row.delta))}
              width={barWidth}
              height={Math.abs(y(row.delta) - y(0))}
              fill={color}
            >
              <title>{`Dose ${formatValue(row.dose)}: observed ${formatValue(row.observed)}, Bliss expected ${formatValue(row.expected)}, difference ${formatValue(row.delta)} (95% interval ${formatValue(row.lo)} to ${formatValue(row.hi)}), n=${row.n}`}</title>
            </rect>
            {Number.isFinite(row.lo) && Number.isFinite(row.hi) ? (
              <g stroke="#111827" strokeWidth={1.4}>
                <line x1={center} x2={center} y1={y(row.lo)} y2={y(row.hi)} />
                <line x1={center - 5} x2={center + 5} y1={y(row.lo)} y2={y(row.lo)} />
                <line x1={center - 5} x2={center + 5} y1={y(row.hi)} y2={y(row.hi)} />
              </g>
            ) : null}
            <text
              x={center}
              y={height - margin.bottom + 18}
              textAnchor={rotate ? "end" : "middle"}
              fontSize={tickFontSize}
              fill="#374151"
              transform={rotate ? `rotate(-45 ${center} ${height - margin.bottom + 18})` : undefined}
            >
              {labels[index]}
            </text>
          </g>
        );
      })}
    </PanelFrame>
  );
}

function IsobolePanel({
  result,
  style,
  selectedFa,
  doseLabel,
}: {
  result: SynergyResult;
  style: PanelStyle;
  selectedFa: number;
  doseLabel: string;
}) {
  const { width, height, tickFontSize, pointSize } = style;
  const row = result.ci.reduce((best, candidate) =>
    Math.abs(candidate.fa - selectedFa) < Math.abs(best.fa - selectedFa) ? candidate : best,
  );
  const [first, second] = result.agents;
  const doseA = row.agentDoses[0];
  const doseB = row.agentDoses[1];
  const mixA = first.share * row.mixtureDose;
  const mixB = second.share * row.mixtureDose;
  const limit = Math.max(doseA, doseB, mixA, mixB) * 1.1;
  const x = scale(0, limit, margin.left, width - margin.right);
  const y = scale(0, limit, height - margin.bottom, margin.top);
  const ticks = niceTicks(0, limit, 5);
  return (
    <PanelFrame
      style={style}
      title={`Isobologram at Fa = ${row.fa}`}
      subtitle="Below the line (shaded): synergy. Dashed line: the mixture's dose ratio."
      xLabel={`${first.name} dose (${doseLabel})`}
      yLabel={`${second.name} dose (${doseLabel})`}
    >
      <path d={`M${x(0)},${y(0)} L${x(doseA)},${y(0)} L${x(0)},${y(doseB)} Z`} fill={SYNERGY_TINT} />
      <Axes style={style} />
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={x(tick)} x2={x(tick)} y1={height - margin.bottom} y2={height - margin.bottom + 5} stroke="#111827" />
          <text x={x(tick)} y={height - margin.bottom + 22} textAnchor="middle" fontSize={tickFontSize} fill="#374151">{formatValue(tick, 3)}</text>
          <line x1={margin.left - 5} x2={margin.left} y1={y(tick)} y2={y(tick)} stroke="#111827" />
          <text x={margin.left - 9} y={y(tick)} textAnchor="end" dominantBaseline="central" fontSize={tickFontSize} fill="#374151">{formatValue(tick, 3)}</text>
        </g>
      ))}
      <line x1={x(doseA)} x2={x(0)} y1={y(0)} y2={y(doseB)} stroke="#111827" strokeWidth={2} />
      <line x1={x(0)} x2={x(limit)} y1={y(0)} y2={y((limit * second.share) / first.share)} stroke="#9ca3af" strokeDasharray="4 4" />
      <circle cx={x(mixA)} cy={y(mixB)} r={Math.max(5, pointSize * 0.8)} fill={mixA / doseA + mixB / doseB < 1 ? SYNERGY_COLOR : ANTAGONISM_COLOR} stroke="#ffffff" strokeWidth={1.5}>
        <title>{`Mixture dose giving Fa ${row.fa}: ${formatValue(row.mixtureDose)} total (${first.name} ${formatValue(mixA)}, ${second.name} ${formatValue(mixB)}); CI ${formatValue(row.ci)}`}</title>
      </circle>
      <text x={x(mixA) + 10} y={y(mixB) - 8} fontSize={tickFontSize} fill="#111827">Mixture (CI {formatValue(row.ci, 2)})</text>
    </PanelFrame>
  );
}

function ciSummaryLevels(result: SynergyResult) {
  return [0.25, 0.5, 0.75, 0.9]
    .map((fa) => result.ci.find((row) => Math.abs(row.fa - fa) < 1e-9))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
}

export function SynergyReport({
  result,
  arms,
  selectedFa,
  doseLabel,
  style,
}: {
  result: SynergyResult;
  arms: SynergyArm[];
  selectedFa: number;
  doseLabel: string;
  style: PanelStyle;
}) {
  const weakFits = [...result.agents.map((agent) => ({ name: agent.name, fit: agent.fit })), { name: result.mixture.name, fit: result.mixture.fit }].filter(
    (entry) => entry.fit && !(entry.fit.r >= 0.9),
  );
  const excluded = result.agents.reduce((sum, agent) => sum + agent.excluded, result.mixture.excluded);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-center gap-4">
        <DoseEffectPanel arms={arms} result={result} style={style} doseLabel={doseLabel} />
        <CombinationIndexPanel result={result} style={style} selectedFa={selectedFa} />
        <BlissPanel result={result} style={style} doseLabel={doseLabel} />
        {result.agents.length === 2 ? (
          <IsobolePanel result={result} style={style} selectedFa={selectedFa} doseLabel={doseLabel} />
        ) : null}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <caption className="px-3 py-2 text-left font-semibold">Median-effect fits (log–log regression)</caption>
            <thead className="bg-muted/60 text-left">
              <tr>
                <th className="px-3 py-1.5">Arm</th>
                <th className="px-3 py-1.5">Share</th>
                <th className="px-3 py-1.5">Dm (Fa = 0.5)</th>
                <th className="px-3 py-1.5">Slope m</th>
                <th className="px-3 py-1.5">r</th>
                <th className="px-3 py-1.5">n</th>
              </tr>
            </thead>
            <tbody>
              {[
                ...result.agents.map((agent) => ({ name: agent.name, share: agent.share, fit: agent.fit })),
                { name: `${result.mixture.name} (mixture)`, share: undefined, fit: result.mixture.fit },
              ].map((entry) => (
                <tr key={entry.name} className="border-t">
                  <td className="px-3 py-1.5 font-medium">{entry.name}</td>
                  <td className="px-3 py-1.5">{entry.share === undefined ? "—" : formatValue(entry.share, 3)}</td>
                  <td className="px-3 py-1.5">{entry.fit ? formatValue(entry.fit.dm) : "—"}</td>
                  <td className="px-3 py-1.5">{entry.fit ? formatValue(entry.fit.m) : "—"}</td>
                  <td className="px-3 py-1.5">{entry.fit ? formatValue(entry.fit.r) : "—"}</td>
                  <td className="px-3 py-1.5">{entry.fit?.n ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <caption className="px-3 py-2 text-left font-semibold">Loewe combination index</caption>
            <thead className="bg-muted/60 text-left">
              <tr>
                <th className="px-3 py-1.5">Fa</th>
                <th className="px-3 py-1.5">CI</th>
                <th className="px-3 py-1.5">95% interval</th>
                <th className="px-3 py-1.5">Interpretation</th>
              </tr>
            </thead>
            <tbody>
              {ciSummaryLevels(result).map((row) => (
                <tr key={row.fa} className="border-t">
                  <td className="px-3 py-1.5">{row.fa}</td>
                  <td className="px-3 py-1.5 font-medium">{formatValue(row.ci)}{row.extrapolated ? "*" : ""}</td>
                  <td className="px-3 py-1.5">{formatValue(row.lo)} – {formatValue(row.hi)}</td>
                  <td className="px-3 py-1.5">{interpretCombinationIndex(row.ci)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 pb-2 text-[11px] text-muted-foreground">* Beyond the tested dose range for at least one arm (extrapolation).</p>
        </div>

        <div className="overflow-x-auto rounded-lg border xl:col-span-2">
          <table className="w-full text-xs">
            <caption className="px-3 py-2 text-left font-semibold">Bliss independence at each tested mixture dose</caption>
            <thead className="bg-muted/60 text-left">
              <tr>
                <th className="px-3 py-1.5">Total dose</th>
                <th className="px-3 py-1.5">n</th>
                <th className="px-3 py-1.5">Observed effect</th>
                <th className="px-3 py-1.5">Bliss expected</th>
                <th className="px-3 py-1.5">Observed − expected</th>
                <th className="px-3 py-1.5">95% interval</th>
                <th className="px-3 py-1.5">Reading</th>
              </tr>
            </thead>
            <tbody>
              {result.bliss.map((row) => {
                const excludesZero = Number.isFinite(row.lo) && (row.lo > 0 || row.hi < 0);
                return (
                  <tr key={row.dose} className="border-t">
                    <td className="px-3 py-1.5">{formatValue(row.dose)}</td>
                    <td className="px-3 py-1.5">{row.n}</td>
                    <td className="px-3 py-1.5">{formatValue(row.observed)}</td>
                    <td className="px-3 py-1.5">{formatValue(row.expected)}</td>
                    <td className="px-3 py-1.5 font-medium">{formatValue(row.delta)}</td>
                    <td className="px-3 py-1.5">{formatValue(row.lo)} to {formatValue(row.hi)}</td>
                    <td className="px-3 py-1.5">
                      {!excludesZero ? "consistent with independence" : row.delta > 0 ? "more than expected (synergy)" : "less than expected (antagonism)"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {weakFits.length ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Poor median-effect fit (r &lt; 0.9) for {weakFits.map((entry) => entry.name).join(", ")}. The combination index depends directly on these curves, so interpret it with caution.
        </p>
      ) : null}
      {excluded ? (
        <p className="text-xs text-muted-foreground">
          {excluded} observation{excluded === 1 ? "" : "s"} with an effect of exactly 0 or 1 (or outside 0–1) cannot be linearised and were left out of the curve fits; they are still used for the Bliss comparison at their dose.
        </p>
      ) : null}
      <div className="rounded-lg bg-muted/50 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
        <p><strong className="text-foreground">Method.</strong> Each arm is fitted with the median-effect equation, Fa/(1−Fa) = (D/Dm)^m. For a fixed-ratio mixture the combination index at effect level Fa is CI = Σ pᵢ·Dmix / Dxᵢ, where Dmix is the total mixture dose that gives Fa, pᵢ is the share of agent i in the mixture and Dxᵢ is the dose of agent i alone that gives the same Fa (Loewe additivity; Chou–Talalay). Bliss expected effect is 1 − Π(1 − Faᵢ(pᵢ·D)). Intervals are percentile bootstrap intervals ({result.usableIterations} of {result.iterations} resamples, stratified by arm and dose).</p>
        <p className="mt-1"><strong className="text-foreground">Cautions.</strong> In simulations with 3 replicates at 7 doses the bootstrap flagged truly additive mixtures about 15% of the time (nominal 5%), so treat borderline intervals as exploratory. CI at effect levels outside the tested range is extrapolated. Both models assume that each metal's dose–response curve is well described by the median-effect equation. Doses must share one unit and every arm needs a partial-effect range. Results are not a substitute for a pre-specified analysis plan.</p>
      </div>
    </div>
  );
}

export type SynergyAnalysis = { name: string; metals: string[]; result: SynergyResult };

const STATUS_STYLE: Record<InteractionStatus, { label: string; color: string; background: string }> = {
  synergy: { label: "synergy", color: SYNERGY_COLOR, background: SYNERGY_TINT },
  antagonism: { label: "antagonism", color: ANTAGONISM_COLOR, background: ANTAGONISM_TINT },
  additive: { label: "additive", color: "#4b5563", background: "#f3f4f6" },
  unknown: { label: "not estimable", color: "#4b5563", background: "#f3f4f6" },
};

function joinNames(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function SynergyOverview({
  analyses,
  selectedFa,
}: {
  analyses: SynergyAnalysis[];
  selectedFa: number;
}) {
  const levels = [0.25, 0.5, 0.75, 0.9];
  const rowAt = (analysis: SynergyAnalysis, fa: number) =>
    analysis.result.ci.find((row) => Math.abs(row.fa - fa) < 1e-9);
  const atSelected = analyses.map((analysis) => {
    const row = nearestCiRow(analysis.result, selectedFa);
    return { analysis, row, status: interactionStatus(row) };
  });
  const attribution = attributeInteraction(
    atSelected.map(({ analysis, row, status }) => ({
      name: analysis.name,
      metals: analysis.metals,
      status,
      ci: row.ci,
    })),
  );
  const metals = [...new Set(analyses.flatMap((analysis) => analysis.metals))];
  const faLabel = atSelected[0]?.row.fa ?? selectedFa;
  const nonAntagonistic = [...attribution.synergistic, ...attribution.additive];

  let headline: string;
  if (!attribution.antagonistic.length) {
    headline = attribution.synergistic.length
      ? `At Fa = ${faLabel} no mixture is antagonistic. Synergy: ${joinNames(attribution.synergistic)}.`
      : `At Fa = ${faLabel} no mixture is clearly synergistic or antagonistic.`;
  } else if (analyses.length < 2) {
    headline = `At Fa = ${faLabel}, ${attribution.antagonistic[0]} is antagonistic, but only one mixture was supplied, so the data cannot say which metal is responsible. Add the pairwise combinations (for example every two-metal mixture) to find out.`;
  } else if (attribution.exclusive.length) {
    headline = `At Fa = ${faLabel}, antagonism appears in ${joinNames(attribution.antagonistic)}. ${joinNames(attribution.exclusive)} ${attribution.exclusive.length === 1 ? "is" : "are"} in every antagonistic mixture and in none of the others${nonAntagonistic.length ? ` (${joinNames(nonAntagonistic)})` : ""}, so ${attribution.exclusive.length === 1 ? "it is" : "they are"} the most likely ${attribution.exclusive.length === 1 ? "driver" : "drivers"}.`;
  } else if (attribution.common.length) {
    headline = `At Fa = ${faLabel}, antagonism appears in ${joinNames(attribution.antagonistic)}. ${joinNames(attribution.common)} ${attribution.common.length === 1 ? "is" : "are"} in all of them, but also in non-antagonistic mixtures (${joinNames(nonAntagonistic)}), so this design cannot single out one metal.`;
  } else {
    headline = `At Fa = ${faLabel}, antagonism appears in ${joinNames(attribution.antagonistic)}, but these mixtures share no single metal.`;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-muted/30 px-4 py-3 text-sm leading-relaxed">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Which metal drives the interaction?
        </p>
        <p className="mt-1">{headline}</p>
        <p className="mt-2 text-[11px] text-muted-foreground">
          A mixture alone cannot separate its metals. This reading compares which metals the
          synergistic, additive and antagonistic mixtures contain. It points to a candidate and
          needs confirmation with further combinations.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <caption className="px-3 py-2 text-left font-semibold">
              Interaction by mixture (combination index, 95% interval)
            </caption>
            <thead className="bg-muted/60 text-left">
              <tr>
                <th className="px-3 py-1.5">Mixture</th>
                {levels.map((fa) => (
                  <th key={fa} className="px-3 py-1.5">Fa {fa}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {analyses.map((analysis) => (
                <tr key={analysis.name} className="border-t">
                  <td className="px-3 py-1.5 font-medium">{analysis.name}</td>
                  {levels.map((fa) => {
                    const row = rowAt(analysis, fa);
                    const style = STATUS_STYLE[interactionStatus(row)];
                    return (
                      <td key={fa} className="px-3 py-1.5" style={{ background: style.background }}>
                        <span className="font-medium" style={{ color: style.color }}>
                          {row ? formatValue(row.ci, 2) : "—"}
                          {row?.extrapolated ? "*" : ""}
                        </span>{" "}
                        <span className="text-muted-foreground">
                          ({row ? `${formatValue(row.lo, 2)}–${formatValue(row.hi, 2)}` : "—"})
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 pb-2 text-[11px] text-muted-foreground">
            Green: interval entirely below 1 (synergy). Orange: entirely above 1 (antagonism). Grey:
            interval includes 1. * extrapolated beyond the tested doses.
          </p>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <caption className="px-3 py-2 text-left font-semibold">
              Each metal's share of the combination index at Fa = {faLabel} (the parts add up to CI)
            </caption>
            <thead className="bg-muted/60 text-left">
              <tr>
                <th className="px-3 py-1.5">Mixture</th>
                {metals.map((metal) => (
                  <th key={metal} className="px-3 py-1.5">{metal}</th>
                ))}
                <th className="px-3 py-1.5">CI</th>
              </tr>
            </thead>
            <tbody>
              {atSelected.map(({ analysis, row, status }) => (
                <tr key={analysis.name} className="border-t">
                  <td className="px-3 py-1.5 font-medium">{analysis.name}</td>
                  {metals.map((metal) => {
                    const index = analysis.result.agents.findIndex((agent) => agent.name === metal);
                    if (index < 0) return <td key={metal} className="px-3 py-1.5 text-muted-foreground">—</td>;
                    const part = (analysis.result.agents[index].share * row.mixtureDose) / row.agentDoses[index];
                    const width = Math.min(100, (part / Math.max(row.ci, 1e-9)) * 100);
                    return (
                      <td key={metal} className="px-3 py-1.5">
                        <div className="flex items-center gap-2">
                          <span className="w-9">{formatValue(part, 2)}</span>
                          <span className="block h-2 rounded bg-slate-300" style={{ width: `${Math.max(4, width * 0.5)}px` }} />
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-3 py-1.5 font-medium" style={{ color: STATUS_STYLE[status].color }}>
                    {formatValue(row.ci, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 pb-2 text-[11px] text-muted-foreground">
            A part is that metal's dose in the mixture divided by the dose of the metal alone that
            gives the same effect. A large part means the metal contributes most of the combined
            burden, not necessarily that it causes the antagonism.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <caption className="px-3 py-2 text-left font-semibold">
            Metals across mixtures at Fa = {faLabel}
          </caption>
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className="px-3 py-1.5">Metal</th>
              <th className="px-3 py-1.5">Mixtures containing it</th>
              <th className="px-3 py-1.5">Antagonistic</th>
              <th className="px-3 py-1.5">Synergistic</th>
              <th className="px-3 py-1.5">Average CI of those mixtures</th>
            </tr>
          </thead>
          <tbody>
            {attribution.metals.map((entry) => (
              <tr key={entry.metal} className="border-t">
                <td className="px-3 py-1.5 font-medium">{entry.metal}</td>
                <td className="px-3 py-1.5">{entry.mixtures}</td>
                <td className="px-3 py-1.5">{entry.antagonistic}</td>
                <td className="px-3 py-1.5">{entry.synergistic}</td>
                <td className="px-3 py-1.5">{formatValue(10 ** entry.meanLogCi, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-3 pb-2 text-[11px] text-muted-foreground">
          Geometric mean of the CI over the mixtures that contain the metal.
        </p>
      </div>
    </div>
  );
}
