"use client";

// График аналитики портфеля. Основан на ReactBits Pro «analytics-2»
// (лицензия проекта), адаптирован под пропсы с реальными данными.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { area, curveMonotoneX, line } from "d3-shape";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDownRight01Icon,
  ArrowRight01Icon,
  ArrowUpRight01Icon,
} from "@hugeicons/core-free-icons";

const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ");

const canvas = "bg-white dark:bg-neutral-950";
const text1 = "text-neutral-900 dark:text-neutral-100";
const text3 = "text-[rgba(245,245,245,0.66)] dark:text-[rgba(245,245,245,0.66)]";
const typeStatLg = "text-[40px]/[44px] font-[450] tabular-nums";
const typeCaption = "text-[12px]/[16px] font-normal tabular-nums";
const panel =
  "relative flex min-w-0 flex-col overflow-hidden rounded-[var(--rb-r-lg,10px)] border border-[rgba(255,255,255,0.08)] bg-neutral-50 text-neutral-900 dark:text-neutral-100 dark:bg-neutral-900";
const panelBody =
  "mx-1 mb-1 flex min-w-0 flex-col overflow-hidden rounded-[var(--rb-r-sm,6px)] border border-[rgba(245,245,245,0.08)] bg-white [&:has(+*)]:mb-0 dark:border-[rgba(245,245,245,0.08)] dark:bg-neutral-950";
const rowsRuled = "divide-y divide-[rgba(245,245,245,0.08)] dark:divide-[rgba(245,245,245,0.08)]";
const segmentedTrack =
  "inline-flex w-fit max-w-full items-stretch gap-0.5 rounded-[var(--rb-r-sm,6px)] bg-[rgba(245,245,245,0.05)] p-0.5 dark:bg-[rgba(245,245,245,0.05)]";
const segmentedMd = "h-8";
const segment =
  "relative inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap [&_svg]:shrink-0 rounded-[var(--rb-r-xs,4px)] px-3 text-[14px]/[16px] font-[450] text-[rgba(245,245,245,0.8)] select-none transition-[background-color,color,outline-color] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] hover:not-aria-checked:bg-[rgba(245,245,245,0.05)] hover:not-aria-checked:text-neutral-900 active:not-aria-checked:bg-[rgba(245,245,245,0.08)] aria-checked:bg-white aria-checked:text-neutral-900 aria-checked:shadow-[0_1px_2px_rgb(0_0_0/0.1)] disabled:cursor-not-allowed disabled:text-[rgba(245,245,245,0.4)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--rb-accent,oklch(20.5%_0_0))] dark:focus-visible:outline-[var(--rb-accent,oklch(100%_0_0))] dark:text-[rgba(245,245,245,0.8)] dark:hover:not-aria-checked:bg-[rgba(245,245,245,0.05)] dark:hover:not-aria-checked:text-neutral-100 dark:active:not-aria-checked:bg-[rgba(245,245,245,0.08)] dark:aria-checked:bg-neutral-700 dark:aria-checked:text-neutral-100 dark:aria-checked:shadow-[0_0_0_1px_rgb(255_255_255/0.16),0_1px_2px_rgb(0_0_0/0.3)] dark:disabled:text-[rgba(245,245,245,0.4)]";
const statCell = "flex min-w-0 flex-col gap-2 px-4 py-3";
const cornerSm = "rounded-[var(--rb-r-sm,6px)]";
const statLabel =
  "text-[14px]/[16px] font-[450] text-[rgba(245,245,245,0.8)] dark:text-[rgba(245,245,245,0.8)]";
const statValueSm =
  "flex min-w-0 flex-wrap items-baseline gap-x-1 text-[20px]/[24px] font-[450] tabular-nums text-neutral-900 dark:text-neutral-100";
const statDelta =
  "inline-flex min-w-0 flex-wrap items-baseline gap-x-1 text-[12px]/[16px] font-[450] tabular-nums [&>svg]:self-center text-[rgba(245,245,245,0.8)] dark:text-[rgba(245,245,245,0.8)]";
const chartGrid = "stroke-[rgba(245,245,245,0.05)] dark:stroke-[rgba(245,245,245,0.05)]";
const chartTick =
  "fill-[rgba(245,245,245,0.66)] text-[12px] tabular-nums dark:fill-[rgba(245,245,245,0.66)]";
const chartInk = "stroke-neutral-900 dark:stroke-neutral-100";
const chartArea = "fill-[rgba(245,245,245,0.05)] dark:fill-[rgba(245,245,245,0.05)]";
const chartCrosshair = "stroke-neutral-900 dark:stroke-neutral-100";
const chartPoint =
  "fill-neutral-900 stroke-white stroke-2 dark:fill-neutral-100 dark:stroke-neutral-900";
const chartTooltip =
  "pointer-events-none absolute z-[70] flex min-w-36 max-w-64 flex-col gap-1.5 rounded-[var(--rb-r-sm,6px)] bg-neutral-900 px-3 py-2 text-[12px]/[16px] font-[450] tabular-nums text-white shadow-[0_12px_24px_-12px_rgb(0_0_0/0.2)] dark:shadow-[0_12px_24px_-12px_rgb(0_0_0/0.6)] dark:bg-neutral-100 dark:text-neutral-900";
const overlayEnter =
  "transition-opacity duration-[160ms] ease-[cubic-bezier(0.2,0,0,1)] starting:opacity-0 motion-reduce:transition-none";
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rb-accent,oklch(20.5%_0_0))] dark:focus-visible:outline-[var(--rb-accent,oklch(100%_0_0))]";

const PAD = { top: 10, right: 1, bottom: 20, left: 36 };
const PLOT_H = 232;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

const compact = (n: number) =>
  Math.abs(n) >= 1_000_000
    ? `${(n / 1_000_000).toFixed(Math.abs(n) >= 10_000_000 ? 0 : 1)}M`
    : Math.abs(n) >= 1_000
      ? `${(n / 1_000).toFixed(Math.abs(n) >= 10_000 ? 0 : 1)}k`
      : `${n}`;

const grouped = (n: number) => n.toLocaleString("en-US");

function niceTicks(max: number, count = 4) {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step =
    (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) *
    mag;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 1000; v += step) ticks.push(v);
  return { top, ticks };
}

function useMeasure<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = ref.current;
    const view = el?.ownerDocument.defaultView;
    if (!el || !view?.ResizeObserver) return;
    const observer = new view.ResizeObserver(([entry]) => {
      const box = entry.contentRect;
      setSize({ width: box.width, height: box.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, size] as const;
}

function moveChoice(
  e: React.KeyboardEvent<HTMLDivElement>,
  count: number,
  index: number,
  select: (next: number) => void,
) {
  const next =
    e.key === "ArrowRight" || e.key === "ArrowDown"
      ? (index + 1) % count
      : e.key === "ArrowLeft" || e.key === "ArrowUp"
        ? (index - 1 + count) % count
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? count - 1
            : -1;
  if (next < 0) return;
  e.preventDefault();
  select(next);
  e.currentTarget
    .querySelectorAll<HTMLElement>('[role="radio"]')
    [next]?.focus();
}

function Delta({ value }: { value: number }) {
  return (
    <>
      <span>
        <HugeiconsIcon
          icon={
            value > 0
              ? ArrowUpRight01Icon
              : value < 0
                ? ArrowDownRight01Icon
                : ArrowRight01Icon
          }
          size={12}
          strokeWidth={1.8}
          aria-hidden="true"
          className="inline-block align-middle"
        />
      </span>
      <span className="sr-only">
        {value > 0 ? "Up" : value < 0 ? "Down" : "No change"}
      </span>
      {Math.abs(value).toFixed(1)}%
    </>
  );
}

const RANGES = ["7D", "30D", "12M"] as const;
type Range = (typeof RANGES)[number];

export interface AnalyticsChartSeries {
  values: number[];
  labels: string[];
}

export interface AnalyticsChartProps {
  /** Заголовок главного показателя, по умолчанию «Net revenue» */
  title?: string;
  /**
   * Реальные данные по периодам. Кнопки сегмент-контрола рендерятся
   * только для переданных периодов; у периода без точек (values пустой)
   * вместо графика показывается честный пустой стейт.
   */
  series: Partial<Record<Range, AnalyticsChartSeries>>;
}

export default function AnalyticsChart({ title = "Net revenue", series }: AnalyticsChartProps) {
  const availableRanges = RANGES.filter((r) => series[r]);
  const [range, setRange] = useState<Range>(availableRanges[0] ?? "30D");
  const [active, setActive] = useState<number | null>(null);
  const [held, setHeld] = useState(0);
  const [ref, size] = useMeasure<HTMLDivElement>();

  const current = series[range];
  const values = current?.values ?? [];
  const labels = current?.labels ?? [];
  const empty = values.length === 0;

  const width = size.width;
  const innerW = Math.max(width - PAD.left - PAD.right, 1);
  const innerH = PLOT_H - PAD.top - PAD.bottom;
  const { top, ticks } = useMemo(
    () => (values.length > 0 ? niceTicks(Math.max(...values)) : { top: 1, ticks: [] as number[] }),
    [values],
  );

  const x = useCallback(
    (i: number) => PAD.left + (i / (values.length - 1)) * innerW,
    [innerW, values.length],
  );
  const y = useCallback(
    (v: number) => PAD.top + innerH - (v / top) * innerH,
    [innerH, top],
  );

  const linePath =
    line<number>()
      .x((_, i) => x(i))
      .y((v) => y(v))
      .curve(curveMonotoneX)(values) ?? "";

  const areaPath =
    area<number>()
      .x((_, i) => x(i))
      .y0(PAD.top + innerH)
      .y1((v) => y(v))
      .curve(curveMonotoneX)(values) ?? "";

  const latest = values[values.length - 1] ?? 0;
  const shown = active === null ? latest : values[active];
  const delta = values.length > 1 ? ((latest - values[0]) / values[0]) * 100 : 0;
  const labelCount = clamp(Math.floor(innerW / 56), 2, 7);
  const labelStep = Math.max(1, Math.ceil(values.length / labelCount));

  const peak = values.length ? Math.max(...values) : 0;
  const low = values.length ? Math.min(...values) : 0;
  const mean = values.length
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : 0;

  const move = (clientX: number) => {
    const el = ref.current;
    if (!el || values.length < 2) return;
    const rect = el.getBoundingClientRect();
    const step = innerW / (values.length - 1);
    const index = clamp(
      Math.round((clientX - rect.left - PAD.left) / step),
      0,
      values.length - 1,
    );
    setActive(index);
    setHeld(index);
  };

  const pick = (option: Range) => {
    setRange(option);
    setActive(null);
    setHeld(0);
  };

  return (
    <div
      className={cx(
        canvas,
        text1,
        "flex h-full min-h-[640px] w-full flex-col justify-center-safe overflow-y-auto",
      )}
    >
      {/* Панель на всю ширину контейнера — по левому краю, как заголовок секции */}
      <div className={cx(panel, "w-full shrink-0")}>
        <div className={cx(panelBody, rowsRuled, "mt-1")}>
          <div className="px-4 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={statLabel}>{title}</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                  <p className={cx(typeStatLg, text1, "privacy-amount")}>${grouped(shown)}</p>
                  {empty ? null : active === null ? (
                    <p className={statDelta}>
                      <Delta value={delta} />
                      <span className={text3}>
                        over {range === "12M" ? "12 months" : `${range} period`}
                      </span>
                    </p>
                  ) : (
                    <p className={statDelta}>
                      <span className={text3}>{labels[active]}</span>
                    </p>
                  )}
                </div>
              </div>

              <div
                role="radiogroup"
                aria-label="Range"
                onKeyDown={(e) =>
                  moveChoice(e, availableRanges.length, availableRanges.indexOf(range), (i) =>
                    pick(availableRanges[i]),
                  )
                }
                className={cx(segmentedTrack, segmentedMd, "shrink-0")}
              >
                {availableRanges.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={option === range}
                    tabIndex={option === range ? 0 : -1}
                    onClick={() => pick(option)}
                    className={segment}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>

            <div
              ref={ref}
              role="img"
              tabIndex={0}
              aria-label={`Net revenue over the last ${range}. Latest ${grouped(latest)} dollars.`}
              onPointerMove={(e) => move(e.clientX)}
              onPointerLeave={() => setActive(null)}
              onBlur={() => setActive(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  const from = active ?? values.length - 1;
                  const index = clamp(
                    from + (e.key === "ArrowLeft" ? -1 : 1),
                    0,
                    values.length - 1,
                  );
                  setActive(index);
                  setHeld(index);
                }
                if (e.key === "Home") {
                  setActive(0);
                  setHeld(0);
                }
                if (e.key === "End") {
                  setActive(values.length - 1);
                  setHeld(values.length - 1);
                }
                if (e.key === "Escape") setActive(null);
              }}
              style={{ height: PLOT_H, touchAction: "pan-y" }}
              className={cx(focusRing, "relative mt-4 cursor-crosshair")}
            >
              {width > 0 && !empty && (
                <svg width={width} height={PLOT_H} className="overflow-visible">
                  {ticks.map((tick) => (
                    <g key={tick}>
                      <line
                        x1={PAD.left}
                        x2={width - PAD.right}
                        y1={y(tick)}
                        y2={y(tick)}
                        shapeRendering="crispEdges"
                        className={chartGrid}
                        strokeWidth={1}
                      />
                      <text x={0} y={y(tick)} dy={-4} className={chartTick}>
                        ${compact(tick)}
                      </text>
                    </g>
                  ))}

                  {labels.map((labelText, i) =>
                    i % labelStep === 0 ? (
                      <text
                        key={labelText}
                        x={x(i)}
                        y={PLOT_H - 4}
                        textAnchor={
                          i === 0
                            ? "start"
                            : i === values.length - 1
                              ? "end"
                              : "middle"
                        }
                        className={chartTick}
                      >
                        {labelText}
                      </text>
                    ) : null,
                  )}

                  <path d={areaPath} className={chartArea} />
                  <path
                    d={linePath}
                    fill="none"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={chartInk}
                  />

                  {active !== null && (
                    <g>
                      <line
                        x1={x(active)}
                        x2={x(active)}
                        y1={PAD.top}
                        y2={PAD.top + innerH}
                        className={chartCrosshair}
                        strokeWidth={1}
                        shapeRendering="crispEdges"
                      />
                      <rect
                        x={x(active) - 4}
                        y={y(values[active]) - 4}
                        width={8}
                        height={8}
                        className={chartPoint}
                      />
                    </g>
                  )}
                </svg>
              )}

              {width > 0 && empty && (
                <div
                  className="flex flex-col items-center justify-center rounded-[var(--rb-r-sm,6px)]"
                  style={{ height: PLOT_H, border: "1px dashed rgba(255,255,255,0.12)" }}
                >
                  <p className="text-[14px] font-medium" style={{ color: "#8A8A93" }}>
                    Not enough data yet
                  </p>
                  <p className="text-[12px] mt-1" style={{ color: "#55555E" }}>
                    The chart will appear once deal prices start updating
                  </p>
                </div>
              )}

              {width > 0 && !empty && (
                <div
                  aria-hidden="true"
                  style={{
                    left: clamp(x(held), 72, Math.max(width - 72, 72)),
                    top: clamp(y(values[held] ?? 0) - 64, 0, PLOT_H - 68),
                  }}
                  className={cx(
                    chartTooltip,
                    overlayEnter,
                    "-translate-x-1/2",
                    active === null ? "opacity-0" : "opacity-100",
                  )}
                >
                  <p className={cx(typeCaption, "whitespace-nowrap")}>
                    {labels[held]}
                  </p>
                  <p className="whitespace-nowrap">
                    ${grouped(values[held] ?? 0)}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-1 p-1 sm:grid-cols-3">
            {[
              { label: "Peak", value: peak },
              { label: "Daily average", value: mean },
              { label: "Lowest", value: low },
            ].map((stat) => (
              <div
                key={stat.label}
                className={cx(statCell, cornerSm, "ps-3 pe-3")}
              >
                <p className={cx(statLabel, "truncate")}>{stat.label}</p>
                <p className={cx(statValueSm, "privacy-amount")}>{empty ? "—" : `$${grouped(stat.value)}`}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
