import type { CSSProperties } from "react";

export type ChartSeries = {
  label: string;
  color: string;
  values: number[];
  fill?: boolean;
  dashed?: boolean;
};

type LineChartProps = {
  id: string;
  ariaLabel: string;
  series: ChartSeries[];
  max: number;
  min?: number;
  ticks: number[];
  xLabels: string[];
  height?: number;
  tickFormat?: (value: number) => string;
  className?: string;
};

const VIEW_W = 1000;
const VIEW_H = 320;

const pointPath = (values: number[], min: number, max: number) =>
  values
    .map((value, index) => {
      const x = values.length === 1 ? 0 : (index / (values.length - 1)) * VIEW_W;
      const span = max - min || 1;
      const y = VIEW_H - ((Math.max(min, Math.min(max, value)) - min) / span) * VIEW_H;
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");

export const LineChart = ({
  id,
  ariaLabel,
  series,
  max,
  min = 0,
  ticks,
  xLabels,
  height = 240,
  tickFormat = (value) => String(value),
  className = "",
}: LineChartProps) => (
  <div
    className={`pd-linechart ${className}`}
    style={{ "--pd-chart-h": `${height}px` } as CSSProperties}
  >
    <div className="pd-linechart__y" aria-hidden="true">
      {ticks.map((tick) => (
        <span
          key={tick}
          style={{ top: `${(1 - (tick - min) / (max - min)) * 100}%` }}
        >
          {tickFormat(tick)}
        </span>
      ))}
    </div>
    <div className="pd-linechart__plot">
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={ariaLabel}
        className="pd-linechart__svg"
      >
        <defs>
          {series.map((item, index) => (
            <linearGradient
              key={item.label}
              id={`${id}-fill-${index}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={item.color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={item.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>

        {Array.from({ length: 7 }, (_, index) => {
          const x = (index / 6) * VIEW_W;
          return (
            <line
              key={`v-${index}`}
              x1={x}
              y1="0"
              x2={x}
              y2={VIEW_H}
              stroke="var(--wall-line)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        {ticks.map((tick) => {
          const y = VIEW_H - ((tick - min) / (max - min)) * VIEW_H;
          return (
            <line
              key={`h-${tick}`}
              x1="0"
              y1={y}
              x2={VIEW_W}
              y2={y}
              stroke="var(--wall-line)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        {series.map((item, index) => {
          const line = pointPath(item.values, min, max);
          const area = `${line} L${VIEW_W} ${VIEW_H} L0 ${VIEW_H} Z`;
          return (
            <g key={item.label}>
              {item.fill ? (
                <path d={area} fill={`url(#${id}-fill-${index})`} stroke="none" />
              ) : null}
              <path
                d={line}
                fill="none"
                stroke={item.color}
                strokeWidth="1.6"
                strokeDasharray={item.dashed ? "5 4" : undefined}
                strokeLinejoin="miter"
                strokeLinecap="butt"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}

        <line
          x1="0"
          y1={VIEW_H - 0.5}
          x2={VIEW_W}
          y2={VIEW_H - 0.5}
          stroke="var(--wall-line-strong)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
    <div className="pd-linechart__x" aria-hidden="true">
      {xLabels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </div>
  </div>
);

type SparklineProps = {
  values: number[];
  color: string;
  width?: number;
  height?: number;
  className?: string;
};

export const Sparkline = ({
  values,
  color,
  width = 86,
  height = 26,
  className = "",
}: SparklineProps) => {
  const max = Math.max(...values) || 1;
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1 || 1)) * 100;
      const y = 26 - ((value - min) / span) * 22 - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      className={`pd-sparkline ${className}`}
      width={width}
      height={height}
      viewBox="0 0 100 26"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="1.2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

type BeatStripProps = {
  beats: ReadonlyArray<0 | 1 | 2>;
  ariaLabel: string;
};

export const BeatStrip = ({ beats, ariaLabel }: BeatStripProps) => {
  const retries = beats.filter((beat) => beat === 1).length;
  const failures = beats.filter((beat) => beat === 2).length;

  return (
    <div className="pd-beats" role="img" aria-label={ariaLabel}>
      {beats.map((beat, index) => (
        <span
          key={index}
          className={`pd-beat pd-beat--${beat === 0 ? "ok" : beat === 1 ? "retry" : "fail"}`}
          title={`hour ${index + 1}: ${beat === 0 ? "ok" : beat === 1 ? "retry" : "failed"}`}
        />
      ))}
      <span className="sr-only">
        {retries} retry hours, {failures} failed hours.
      </span>
    </div>
  );
};

type ColumnChartProps = {
  values: number[];
  max: number;
  labels?: string[];
  axisLabels: string[];
  highlightFrom?: number;
  tone?: "signal" | "mint" | "paper";
  ariaLabel: string;
  className?: string;
};

export const ColumnChart = ({
  values,
  max,
  labels,
  axisLabels,
  highlightFrom = values.length,
  tone = "signal",
  ariaLabel,
  className = "",
}: ColumnChartProps) => (
  <div
    className={`pd-columnchart ${className}`}
    style={{ "--pd-cols": values.length } as CSSProperties}
    role="img"
    aria-label={ariaLabel}
  >
    <div className="pd-columnchart__plot" aria-hidden="true">
      {values.map((value, index) => (
        <div
          className={`pd-columnchart__col ${index >= highlightFrom ? `pd-columnchart__col--${tone}` : ""}`}
          key={index}
          title={labels?.[index] ? `${labels[index]} · ${value}` : String(value)}
        >
          <span
            className="pd-columnchart__bar"
            style={{ height: `${Math.max(2, (value / max) * 100)}%` }}
          />
        </div>
      ))}
    </div>
    <div className="pd-columnchart__axis" aria-hidden="true">
      {axisLabels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </div>
  </div>
);
