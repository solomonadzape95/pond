import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand-mark";
import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/server/admin-auth";
import { AdminNav } from "./components/admin-nav";
import { BeatStrip, ColumnChart, LineChart, Sparkline } from "./components/charts";
import {
  activity,
  browserSplit,
  content,
  deviceSplit,
  engagement,
  events,
  growth,
  live,
  overviewMetrics,
  providerSplit,
  retention,
  sections,
  surfaceSplit,
  syncHealth,
  topDomains,
  topTags,
  topWords,
} from "./data";
import "./admin.css";

export const metadata: Metadata = {
  title: "pond — admin",
  description: "Admin dashboard. Sample data only.",
  robots: { index: false, follow: false },
};

const TONE_COLOR: Record<string, string> = {
  signal: "var(--wall-signal)",
  mint: "var(--wall-mint)",
  rose: "var(--wall-rose)",
  amber: "var(--wall-amber)",
  ink: "var(--wall-ink)",
  faint: "var(--wall-faint)",
};

const number = (value: number) => value.toLocaleString("en-US");

const heat = (value: number) => `rgba(111, 140, 255, ${(0.05 + (value / 100) * 0.3).toFixed(2)})`;

const SectionHead = ({
  index,
  label,
  title,
  meta,
}: {
  index: string;
  label: string;
  title: string;
  meta: ReactNode;
}) => (
  <header className="pd-section-head">
    <div className="pd-section-head__tag">
      <span className="pd-section-head__index">{index}</span>
      <span className="pd-section-head__label">{label}</span>
    </div>
    <div className="pd-section-head__body">
      <h2>{title}</h2>
    </div>
    <div className="pd-section-head__meta">{meta}</div>
  </header>
);

const Panel = ({
  title,
  meta,
  tag,
  headExtra,
  children,
  className = "",
  id,
}: {
  title: string;
  meta?: ReactNode;
  tag?: string;
  headExtra?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) => (
  <section className={`pd-panel ${className}`} id={id}>
    <header className="pd-panel__head">
      <div className="pd-panel__title">
        <span className="pd-panel__label">{title}</span>
        {tag ? <span className="pd-chip">{tag}</span> : null}
      </div>
      <div className="pd-panel__head-right">
        {headExtra}
        {meta ? <span className="pd-panel__meta">{meta}</span> : null}
      </div>
    </header>
    <div className="pd-panel__body">{children}</div>
  </section>
);

const Legend = ({ items }: { items: { label: string; tone: string }[] }) => (
  <span className="pd-legend">
    {items.map((item) => (
      <span key={item.label} className="pd-legend__item">
        <i className={`pd-dot pd-dot--${item.tone}`} />
        {item.label}
      </span>
    ))}
  </span>
);

const Statband = () => (
  <div className="pd-statband">
    {overviewMetrics.map((metric) => (
      <div className="pd-stat" key={metric.label}>
        <div className="pd-stat__label">{metric.label}</div>
        <div className="pd-stat__value">
          {metric.value}
          {metric.unit ? <span>{metric.unit}</span> : null}
        </div>
        <div className="pd-stat__foot">
          <span className={`pd-delta pd-tone--${metric.tone}`}>{metric.note}</span>
          <Sparkline
            values={metric.spark}
            color={TONE_COLOR[metric.tone]}
            className="pd-stat__spark"
          />
        </div>
      </div>
    ))}
  </div>
);

const SplitGroup = ({
  title,
  rows,
  note,
  compact = false,
}: {
  title: string;
  rows: { label: string; value: number; detail?: string; tone: string }[];
  note: string;
  compact?: boolean;
}) => (
  <div className={`pd-split ${compact ? "pd-split--compact" : ""}`}>
    <div className="pd-split__head">
      <span>{title}</span>
      <span>{note}</span>
    </div>
    <div
      className="pd-split__bar"
      role="img"
      aria-label={rows.map((row) => `${row.label} ${row.value}%`).join(", ")}
    >
      {rows.map((row) => (
        <span
          key={row.label}
          className={`pd-fill--${row.tone}`}
          style={{ width: `${row.value}%` }}
        />
      ))}
    </div>
    <div className="pd-split__rows">
      {rows.map((row) => (
        <div className="pd-split__row" key={row.label}>
          <span className={`pd-dot pd-dot--${row.tone}`} />
          <span className="pd-split__label">{row.label}</span>
          {row.detail ? <span className="pd-split__detail">{row.detail}</span> : null}
          <span className="pd-split__value">{row.value}%</span>
        </div>
      ))}
    </div>
  </div>
);

const RankRows = ({
  rows,
  valueLabel,
}: {
  rows: { label: string; value: number; width: number; detail?: string; tone?: string }[];
  valueLabel?: string;
}) => (
  <div className="pd-ranks">
    {rows.map((row, index) => (
      <div className="pd-rank" key={row.label}>
        <span className="pd-rank__idx">{String(index + 1).padStart(2, "0")}</span>
        <span className="pd-rank__label">
          {row.label}
          {row.detail ? <small>{row.detail}</small> : null}
        </span>
        <span className="pd-rank__bar" aria-hidden="true">
          <span
            className={`pd-fill--${row.tone ?? "signal"}`}
            style={{ width: `${Math.max(2, row.width)}%` }}
          />
        </span>
        <span className="pd-rank__value">
          {number(row.value)}
          {valueLabel ? <small>{valueLabel}</small> : null}
        </span>
      </div>
    ))}
  </div>
);

const Readouts = ({
  items,
}: {
  items: { label: string; value: string; note: ReactNode; tone?: string }[];
}) => (
  <div className="pd-readouts">
    {items.map((item) => (
      <div className="pd-readout" key={item.label}>
        <span className="pd-readout__label">{item.label}</span>
        <strong className={item.tone ? `pd-tone--${item.tone}` : undefined}>{item.value}</strong>
        <span className="pd-readout__note">{item.note}</span>
      </div>
    ))}
  </div>
);

const CohortTable = () => (
  <div className="pd-cohort-wrap">
    <div className="pd-cohort-scroll">
      <table className="pd-cohort">
        <caption className="sr-only">
          Weekly new-pond retention: share of each cohort active in weeks zero through six.
        </caption>
        <thead>
          <tr>
            <th scope="col">cohort</th>
            <th scope="col">n</th>
            {["w0", "w1", "w2", "w3", "w4", "w5", "w6"].map((week) => (
              <th scope="col" key={week}>
                {week}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {retention.cohorts.map((cohort) => (
            <tr key={cohort.label}>
              <th scope="row">
                <span>{cohort.label}</span>
                <small>week of</small>
              </th>
              <td className="pd-cohort__size">{cohort.size}</td>
              {cohort.weeks.map((value, index) =>
                value === null ? (
                  <td className="pd-cohort__empty" key={index}>
                    —
                  </td>
                ) : (
                  <td
                    key={index}
                    style={{ backgroundColor: heat(value) }}
                    title={`${cohort.label} · w${index} · ${value}% · ${Math.round(
                      (cohort.size * value) / 100,
                    )} of ${cohort.size}`}
                  >
                    <span className={value === 100 ? "is-base" : undefined}>{value}</span>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="pd-cohort__legend">
      <span>% of cohort active</span>
      <span className="pd-cohort__scale" aria-hidden="true">
        {[8, 16, 28, 44].map((value) => (
          <i key={value} style={{ backgroundColor: heat(value) }} />
        ))}
      </span>
      <span>0 → 50%</span>
      <span className="pd-cohort__dash">— not elapsed</span>
    </div>
  </div>
);

const ActivationTable = ({
  rows,
  label,
  unit,
}: {
  rows: { label: string; n: number; firstDrop: number; w4: number }[];
  label: string;
  unit: string;
}) => (
  <div className="pd-act-table">
    <div className="pd-act-table__head">
      <span>{label}</span>
      <span>{unit}</span>
      <span>first drop</span>
      <span>w4 return</span>
    </div>
    {rows.map((row) => (
      <div className="pd-act-table__row" key={row.label}>
        <span className="pd-act-table__name">{row.label}</span>
        <span>{row.n}</span>
        <span className="pd-act-table__rate">
          <i aria-hidden="true">
            <span style={{ width: `${row.firstDrop}%` }} />
          </i>
          {row.firstDrop}%
        </span>
        <span className="pd-act-table__rate">
          <i aria-hidden="true">
            <span style={{ width: `${row.w4}%` }} />
          </i>
          {row.w4}%
        </span>
      </div>
    ))}
  </div>
);

export default async function AdminPage() {
  const cookieStore = await cookies();

  if (!verifyAdminSession(cookieStore.get(ADMIN_COOKIE)?.value)) {
    redirect("/admin/login");
  }

  return (
    <div className="pd-root">
      <a className="pd-skip" href="#overview">
        skip to content
      </a>

      <div className="pd-frame">
        <aside className="pd-rail">
          <div className="pd-rail__top">
            <Link className="pd-brand" href="/" aria-label="pond home">
              <BrandMark size={24} />
              <span>
                pond<span className="pd-brand__dot">.</span>
              </span>
            </Link>
            <span className="pd-rail__plate">admin</span>
          </div>

          <AdminNav items={sections} />
        </aside>

        <main className="pd-main" id="top">
          <header className="pd-mast pd-mast--compact">
            <div className="pd-mast__top">
              <div className="pd-crumbs">
                <span>pond</span>
                <i>/</i>
                <strong>admin</strong>
              </div>
              <div className="pd-mast__utility">
                <span className="pd-badge pd-badge--sample">sample data</span>
                <Link className="pd-mast__back" href="/">
                  ← back to pond
                </Link>
              </div>
            </div>

            <div className="pd-mast__main">
              <div className="pd-mast__title">
                <h1>Admin</h1>
                <p className="pd-deck">
                  30-day usage and sync health. Ciphertext-only store; content panels are
                  opt-in aggregates.
                </p>
              </div>
            </div>
          </header>

          <section id="overview" className="pd-section pd-section--first">
            <SectionHead
              index="01"
              label="overview"
              title="the pond in one screen"
              meta="30d sample"
            />

            <Statband />

            <div className="pd-grid pd-grid--overview">
              <Panel
                className="pd-span-8 pd-panel--chart"
                title="drops + active users"
                tag="aggregate"
                meta="daily / last 30 days"
                headExtra={
                  <Legend
                    items={[
                      { label: "drops", tone: "signal" },
                      { label: "active users", tone: "mint" },
                    ]}
                  />
                }
              >
                <LineChart
                  id="activity"
                  ariaLabel="Daily drops and active users over the last 30 days. Drops peak at 287 on November 23."
                  series={[
                    {
                      label: "drops",
                      color: TONE_COLOR.signal,
                      values: activity.drops,
                      fill: true,
                    },
                    {
                      label: "active users",
                      color: TONE_COLOR.mint,
                      values: activity.users,
                    },
                  ]}
                  max={400}
                  ticks={[0, 100, 200, 300, 400]}
                  xLabels={activity.xLabels}
                  height={260}
                />
                <div className="pd-chart-foot">
                  <div>
                    <span>peak drop day</span>
                    <strong>{activity.peak}</strong>
                  </div>
                  <div>
                    <span>median drops</span>
                    <strong>{activity.median} / day</strong>
                  </div>
                  <div>
                    <span>30d drops</span>
                    <strong>{activity.total}</strong>
                  </div>
                  <div>
                    <span>active / 30d</span>
                    <strong>862 users</strong>
                  </div>
                </div>
              </Panel>

              <Panel
                className="pd-span-4"
                title="provider / surface"
                tag="aggregate"
                meta="30d share"
              >
                <div className="pd-splits">
                  <SplitGroup title="sign-in provider" rows={providerSplit} note="all ponds" />
                  <SplitGroup title="capture surface" rows={surfaceSplit} note="events" />
                  <SplitGroup title="device" rows={deviceSplit} note="events" compact />
                  <SplitGroup title="browser" rows={browserSplit} note="events" compact />
                </div>
              </Panel>

              <Panel
                className="pd-span-7"
                title="top domains"
                tag="opt-in aggregate"
                meta="by drops / 30d"
                headExtra={
                  <a className="pd-panel__link" href="#content">
                    content →
                  </a>
                }
              >
                <RankRows
                  rows={topDomains.slice(0, 7).map((domain) => ({
                    label: domain.domain,
                    value: domain.drops,
                    width: (domain.drops / topDomains[0].drops) * 100,
                    detail: `${domain.share}% of drops`,
                    tone: "signal",
                  }))}
                />
              </Panel>

              <Panel className="pd-span-5" title="top tags" meta="tag hits / 30d">
                <div className="pd-tagbank pd-tagbank--compact">
                  {topTags.slice(0, 10).map((tag) => (
                    <span className={`pd-tag pd-tag--${tag.size}`} key={tag.tag}>
                      {tag.tag}
                      <small>{number(tag.count)}</small>
                    </span>
                  ))}
                </div>
                <div className="pd-mini-stats">
                  <div>
                    <span>tagged on capture</span>
                    <strong>97.2%</strong>
                  </div>
                  <div>
                    <span>avg tags / drop</span>
                    <strong>4.8</strong>
                  </div>
                </div>
              </Panel>
            </div>
          </section>

          <section id="growth" className="pd-section">
            <SectionHead
              index="02"
              label="growth"
              title="where the pond leaks"
              meta="30d"
            />

            <Readouts
              items={[
                {
                  label: "new ponds / 30d",
                  value: growth.newPonds,
                  note: growth.newPondsDelta,
                  tone: "mint",
                },
                {
                  label: "landing → first drop",
                  value: growth.landingToFirstDrop,
                  note: "end-to-end activation",
                },
                {
                  label: "biggest step leak",
                  value: growth.worstStep,
                  note: growth.worstStepLabel,
                  tone: "rose",
                },
                {
                  label: "arrive by pond invite",
                  value: growth.inviteShare,
                  note: "converts best (92% first drop)",
                  tone: "mint",
                },
              ]}
            />

            <div className="pd-grid pd-grid--growth">
              <Panel
                className="pd-span-7"
                title="activation funnel"
                tag="new users / 30d"
                meta="bars = conversion from previous step"
              >
                <div className="pd-funnel">
                  <div className="pd-funnel__head" aria-hidden="true">
                    <span>step</span>
                    <span>conversion from previous step</span>
                    <span>of prev</span>
                    <span>count</span>
                    <span>of all</span>
                  </div>
                  {growth.funnel.map((step) => (
                    <div
                      className={`pd-funnel__row ${step.index === "04" ? "pd-funnel__row--leak" : ""}`}
                      key={step.index}
                    >
                      <span className="pd-funnel__idx">{step.index}</span>
                      <span className="pd-funnel__label">
                        <strong>{step.label}</strong>
                        <small>{step.note}</small>
                      </span>
                      <span className="pd-funnel__bar" aria-hidden="true">
                        <span
                          className={`pd-fill--${step.tone}`}
                          style={{ width: `${Math.max(2, step.width)}%` }}
                        />
                      </span>
                      <span className="pd-funnel__step">{step.ofPrev}</span>
                      <span className="pd-funnel__count">{step.value}</span>
                      <span className="pd-funnel__all">{step.ofAll}</span>
                    </div>
                  ))}
                </div>
                <div className="pd-leak">
                  <span className="pd-leak__tag">largest drop</span>
                  <strong>auth start → pond connected</strong>
                </div>
                <div className="pd-ttfd">
                  <div className="pd-ttfd__head">
                    <span>time to first drop / connected ponds</span>
                    <span>median 42 sec</span>
                  </div>
                  <div className="pd-ttfd__bar" aria-hidden="true">
                    {growth.timeToFirstDrop.map((row, index) => (
                      <span
                        key={row.label}
                        className={`pd-fill--${(["mint", "signal", "amber", "rose"] as const)[index]}`}
                        style={{ width: `${row.value}%` }}
                      />
                    ))}
                  </div>
                  <div className="pd-ttfd__legend">
                    {growth.timeToFirstDrop.map((row) => (
                      <span key={row.label}>
                        {row.label} <strong>{row.value}%</strong>
                      </span>
                    ))}
                  </div>
                </div>
              </Panel>

              <Panel
                className="pd-span-5"
                title="new ponds"
                meta="weekly / 12 weeks"
                headExtra={<span className="pd-panel__accent">+15.7%</span>}
              >
                <ColumnChart
                  values={growth.weeklyPonds}
                  max={200}
                  axisLabels={growth.weeklyLabels}
                  highlightFrom={8}
                  ariaLabel="New ponds per week over twelve weeks, rising from 82 to 174."
                />
                <div className="pd-chart-foot pd-chart-foot--three">
                  <div>
                    <span>last week</span>
                    <strong>174</strong>
                  </div>
                  <div>
                    <span>4-week total</span>
                    <strong>642</strong>
                  </div>
                  <div>
                    <span>prior 4 weeks</span>
                    <strong>555</strong>
                  </div>
                </div>
              </Panel>

              <Panel
                className="pd-span-5"
                title="auth provider → first drop"
                tag="aggregate"
                meta="new ponds / 30d"
              >
                <div className="pd-stacked" aria-hidden="true">
                  {growth.providers.map((provider) => (
                    <span
                      key={provider.label}
                      className={`pd-fill--${provider.tone}`}
                      style={{ width: `${provider.share}%` }}
                    />
                  ))}
                </div>
                <div className="pd-provider-list">
                  {growth.providers.map((provider) => (
                    <div className="pd-provider" key={provider.label}>
                      <div className="pd-provider__top">
                        <span className={`pd-dot pd-dot--${provider.tone}`} />
                        <strong>{provider.label}</strong>
                        <span>{number(provider.connected)} ponds</span>
                        <em>{provider.share}%</em>
                      </div>
                      <div className="pd-provider__bar" aria-hidden="true">
                        <span
                          className={`pd-fill--${provider.tone}`}
                          style={{ width: `${provider.firstDrop}%` }}
                        />
                      </div>
                      <div className="pd-provider__foot">
                        <span>first drop</span>
                        <strong>{provider.firstDrop}%</strong>
                        <span>{provider.drops} drops</span>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel
                className="pd-span-7"
                title="arrival source → activation"
                tag="opt-in aggregate"
                meta="new ponds / 30d"
              >
                <div className="pd-ref-table">
                  <div className="pd-ref-table__head">
                    <span>source</span>
                    <span>ponds</span>
                    <span>share</span>
                    <span>first drop</span>
                    <span>w4</span>
                  </div>
                  {growth.referrers.map((row, index) => (
                    <div className="pd-ref-table__row" key={row.source}>
                      <span className="pd-ref-table__source">
                        <i
                          className={`pd-dot pd-dot--${
                            row.source === "pond invite" || row.source === "github.com"
                              ? "mint"
                              : index === 0
                                ? "signal"
                                : "faint"
                          }`}
                        />
                        {row.source}
                      </span>
                      <span>{number(row.ponds)}</span>
                      <span className="pd-ref-table__share">
                        <i aria-hidden="true">
                          <span style={{ width: `${(row.share / 34) * 100}%` }} />
                        </i>
                        {row.share}%
                      </span>
                      <span>{row.firstDrop}%</span>
                      <span>{row.w4}%</span>
                    </div>
                  ))}
                </div>
              </Panel>
            </div>
          </section>

          <section id="engagement" className="pd-section">
            <SectionHead
              index="03"
              label="engagement"
              title="what people do in the pond"
              meta="30d"
            />

            <div className="pd-grid pd-grid--engagement">
              <Panel className="pd-span-4" title="audience ladder" tag="aggregate" meta="unique users">
                <div className="pd-ladder">
                  <div className="pd-ladder__row">
                    <span>dau</span>
                    <strong>{engagement.dau}</strong>
                    <div className="pd-ladder__bar" aria-hidden="true">
                      <span style={{ width: "38%" }} />
                    </div>
                    <em>38.1% of mau</em>
                  </div>
                  <div className="pd-ladder__row">
                    <span>wau</span>
                    <strong>{engagement.wau}</strong>
                    <div className="pd-ladder__bar" aria-hidden="true">
                      <span style={{ width: "81%" }} />
                    </div>
                    <em>80.9% of mau</em>
                  </div>
                  <div className="pd-ladder__row">
                    <span>mau</span>
                    <strong>{engagement.mau}</strong>
                    <div className="pd-ladder__bar" aria-hidden="true">
                      <span style={{ width: "100%" }} />
                    </div>
                    <em>last 30d</em>
                  </div>
                </div>
                <div className="pd-ladder__ratio">
                  <span>dau / mau</span>
                  <strong>38.1%</strong>
                  <em>+1.4 pp</em>
                </div>
                <div className="pd-ladder__foot">
                  <span>avg daily active</span>
                  <strong>328</strong>
                  <span>drops / active pond</span>
                  <strong>6.2 / mo</strong>
                </div>
              </Panel>

              <Panel className="pd-span-8" title="interaction mix" meta="30d / all surfaces">
                <div className="pd-bars">
                  {engagement.interactions.map((row) => (
                    <div className="pd-bar-row" key={row.label}>
                      <span className="pd-bar-row__label">{row.label}</span>
                      <span className="pd-bar-row__track" aria-hidden="true">
                        <span
                          className={`pd-fill--${row.tone}`}
                          style={{ width: `${(row.value / 42180) * 100}%` }}
                        />
                      </span>
                      <span className="pd-bar-row__value">{number(row.value)}</span>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel
                className="pd-span-7 pd-panel--chart"
                title="weekly audience"
                tag="aggregate"
                meta="12 weeks"
                headExtra={
                  <Legend
                    items={[
                      { label: "wau", tone: "signal" },
                      { label: "mau", tone: "mint" },
                    ]}
                  />
                }
              >
                <LineChart
                  id="audience"
                  ariaLabel="Weekly active and monthly active users over twelve weeks. WAU rises from 512 to 697 and MAU from 702 to 862."
                  series={[
                    {
                      label: "wau",
                      color: TONE_COLOR.signal,
                      values: engagement.weekly.wau,
                      fill: true,
                    },
                    {
                      label: "mau",
                      color: TONE_COLOR.mint,
                      values: engagement.weekly.mau,
                    },
                  ]}
                  max={900}
                  ticks={[0, 300, 600, 900]}
                  xLabels={engagement.weekly.labels}
                  height={230}
                  tickFormat={(value) => number(value)}
                />
                <div className="pd-chart-foot pd-chart-foot--three">
                  <div>
                    <span>wau / 12 weeks</span>
                    <strong className="pd-tone--mint">+36.1%</strong>
                  </div>
                  <div>
                    <span>mau / 12 weeks</span>
                    <strong className="pd-tone--mint">+22.8%</strong>
                  </div>
                  <div>
                    <span>stickiness</span>
                    <strong>38.1%</strong>
                  </div>
                </div>
              </Panel>

              <Panel
                id="search"
                className="pd-span-5"
                title="top searches"
                tag="opt-in aggregate"
                meta="normalized / 30d"
              >
                <div className="pd-searches">
                  {engagement.searchTerms.slice(0, 8).map((row, index) => (
                    <div className="pd-search-row" key={row.term}>
                      <span className="pd-search-row__idx">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="pd-search-row__term">{row.term}</span>
                      <span className="pd-search-row__track" aria-hidden="true">
                        <span
                          className="pd-fill--signal"
                          style={{ width: `${(row.count / 842) * 100}%` }}
                        />
                      </span>
                      <span className="pd-search-row__count">{row.count}</span>
                      <span
                        className={`pd-search-row__delta ${
                          row.delta.startsWith("−") ? "pd-tone--amber" : "pd-tone--mint"
                        }`}
                      >
                        {row.delta}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pd-quality">
                  {engagement.searchQuality.map((row) => (
                    <div key={row.label}>
                      <span>{row.label}</span>
                      <strong className={row.tone ? `pd-tone--${row.tone}` : undefined}>
                        {row.value}
                      </strong>
                    </div>
                  ))}
                </div>
              </Panel>
            </div>
          </section>

          <section id="content" className="pd-section">
            <SectionHead
              index="04"
              label="content"
              title="what the pond keeps"
              meta="30d"
            />

            <div className="pd-grid pd-grid--content">
              <Panel className="pd-span-5" title="most-saved categories" meta="all drops">
                <div className="pd-category-bar" aria-hidden="true">
                  {content.categories.map((category, index) => (
                    <span
                      key={category.label}
                      className={`pd-fill--${(["signal", "mint", "paper", "amber", "faint", "signal", "rose"] as const)[index]}`}
                      style={{ width: `${category.share}%` }}
                    />
                  ))}
                </div>
                <div className="pd-categories">
                  {content.categories.map((category, index) => (
                    <div className="pd-category" key={category.label}>
                      <span
                        className={`pd-dot pd-dot--${(["signal", "mint", "ink", "amber", "faint", "signal", "rose"] as const)[index]}`}
                      />
                      <span>{category.label}</span>
                      <strong>{category.share}%</strong>
                      <small>{number(category.value)}</small>
                    </div>
                  ))}
                </div>
                <div className="pd-mini-stats pd-mini-stats--bordered">
                  <div>
                    <span>design + software</span>
                    <strong>52%</strong>
                  </div>
                  <div>
                    <span>research + reading</span>
                    <strong>28%</strong>
                  </div>
                </div>
              </Panel>

              <Panel
                className="pd-span-7"
                title="tags + words"
                tag="opt-in aggregate"
                meta="tag hits / normalized tokens"
              >
                <div className="pd-signal-split">
                  <div className="pd-tagbank">
                    <div className="pd-subhead">
                      <span>top tags</span>
                      <span>30d hits</span>
                    </div>
                    <div className="pd-tagbank__items">
                      {topTags.map((tag) => (
                        <span className={`pd-tag pd-tag--${tag.size}`} key={tag.tag}>
                          {tag.tag}
                          <small>{number(tag.count)}</small>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="pd-wordbank">
                    <div className="pd-subhead">
                      <span>top words</span>
                      <span>tokens</span>
                    </div>
                    {topWords.map((word) => (
                      <div className="pd-word" key={word.word}>
                        <span>{word.word}</span>
                        <i aria-hidden="true">
                          <span style={{ width: `${(word.count / topWords[0].count) * 100}%` }} />
                        </i>
                        <strong>{number(word.count)}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>

            </div>
          </section>

          <section id="sync" className="pd-section">
            <SectionHead
              index="05"
              label="sync health"
              title="the ciphertext is moving"
              meta="30d"
            />

            <div className="pd-sync-hero">
              <div className="pd-sync-hero__main">
                <span className="pd-label">sync success / 30d</span>
                <strong>
                  99.43<em>%</em>
                </strong>
                <p>
                  {syncHealth.ok} ok · <span>{syncHealth.failed} failed</span> · {syncHealth.jobs}{" "}
                  jobs
                </p>
              </div>
              <div className="pd-sync-hero__beat">
                <div className="pd-sync-hero__beat-head">
                  <span>72h signal</span>
                  <span>1 tick = 1 hour</span>
                </div>
                <BeatStrip
                  beats={syncHealth.beats}
                  ariaLabel="Seventy-two hour sync health strip: 56 healthy hours, 10 retry hours, and 6 failed hours."
                />
                <div className="pd-beats-legend">
                  <span>
                    <i className="pd-beat pd-beat--ok" /> ok
                  </span>
                  <span>
                    <i className="pd-beat pd-beat--retry" /> retry
                  </span>
                  <span>
                    <i className="pd-beat pd-beat--fail" /> fail
                  </span>
                  <span>last 72h / sample</span>
                </div>
              </div>
              <div className="pd-sync-hero__reads">
                <div>
                  <span>p50</span>
                  <strong>
                    {syncHealth.p50}
                    <em>ms</em>
                  </strong>
                </div>
                <div>
                  <span>p95</span>
                  <strong>
                    {syncHealth.p95}
                    <em>ms</em>
                  </strong>
                </div>
                <div>
                  <span>p99</span>
                  <strong>
                    {syncHealth.p99}
                    <em>ms</em>
                  </strong>
                </div>
              </div>
            </div>

            <div className="pd-grid pd-grid--sync">
              <Panel
                className="pd-span-8 pd-panel--chart"
                title="sync jobs"
                tag="system metadata"
                meta="daily / 30d"
              >
                <LineChart
                  id="sync-jobs"
                  ariaLabel="Daily sync job volume over thirty days, between 2,088 and 2,510 jobs per day."
                  series={[
                    {
                      label: "jobs",
                      color: TONE_COLOR.signal,
                      values: syncHealth.volumes,
                      fill: true,
                    },
                  ]}
                  max={2600}
                  ticks={[0, 650, 1300, 1950, 2600]}
                  xLabels={activity.xLabels}
                  height={230}
                  tickFormat={(value) => number(value)}
                />
                <div className="pd-chart-foot">
                  <div>
                    <span>30d jobs</span>
                    <strong>{syncHealth.jobs}</strong>
                  </div>
                  <div>
                    <span>daily avg</span>
                    <strong>2,276</strong>
                  </div>
                  <div>
                    <span>peak day</span>
                    <strong>2,510</strong>
                  </div>
                  <div>
                    <span>failure rate</span>
                    <strong className="pd-tone--amber">0.57%</strong>
                  </div>
                </div>
              </Panel>

              <Panel className="pd-span-4" title="failure reasons" meta="387 failed / 30d">
                <div className="pd-failures">
                  {syncHealth.failureReasons.map((reason) => (
                    <div className="pd-failure" key={reason.reason}>
                      <div className="pd-failure__top">
                        <span>{reason.reason}</span>
                        <strong>{reason.share}%</strong>
                      </div>
                      <div className="pd-failure__bar" aria-hidden="true">
                        <span style={{ width: `${(reason.share / 41) * 100}%` }} />
                      </div>
                      <span className="pd-failure__count">{reason.count} jobs</span>
                    </div>
                  ))}
                </div>
                <div className="pd-failure-policy">
                  <span>retry policy</span>
                  <strong>3 attempts</strong>
                  <span>2s → 30s backoff</span>
                </div>
              </Panel>

              <Panel className="pd-span-6" title="payload + boards" meta="30d">
                <div className="pd-instrument-grid">
                  <div>
                    <span>payload moved</span>
                    <strong>{syncHealth.payload.bytes}</strong>
                    <small>30d</small>
                  </div>
                  <div>
                    <span>avg push</span>
                    <strong>{syncHealth.payload.push}</strong>
                    <small>ciphertext</small>
                  </div>
                  <div>
                    <span>avg pull</span>
                    <strong>{syncHealth.payload.pull}</strong>
                    <small>ciphertext</small>
                  </div>
                  <div>
                    <span>retry overhead</span>
                    <strong>{syncHealth.payload.retries}</strong>
                    <small>of bytes</small>
                  </div>
                </div>
                <div className="pd-active-boards">
                  <div>
                    <span>boards / 24h</span>
                    <strong>{syncHealth.payload.active24h}</strong>
                  </div>
                  <div>
                    <span>avg / day</span>
                    <strong>{syncHealth.payload.activeDay}</strong>
                  </div>
                  <div>
                    <span>monthly</span>
                    <strong>{syncHealth.payload.activeMonth}</strong>
                  </div>
                </div>
              </Panel>

              <Panel className="pd-span-6" title="storage growth" meta="12 weeks / ciphertext">
                <LineChart
                  id="storage"
                  ariaLabel="Ciphertext storage rising from 10.7 to 12.4 gigabytes over twelve weeks."
                  series={[
                    {
                      label: "storage",
                      color: TONE_COLOR.mint,
                      values: syncHealth.storage,
                      fill: true,
                    },
                  ]}
                  min={10}
                  max={13}
                  ticks={[10, 11, 12, 13]}
                  xLabels={["sep 08", "sep 29", "oct 20", "nov 10", "nov 30"]}
                  height={172}
                  tickFormat={(value) => `${value}gb`}
                />
                <div className="pd-chart-foot pd-chart-foot--three">
                  <div>
                    <span>now</span>
                    <strong>12.4 gb</strong>
                  </div>
                  <div>
                    <span>12-week growth</span>
                    <strong className="pd-tone--amber">+1.7 gb</strong>
                  </div>
                  <div>
                    <span>avg / drop</span>
                    <strong>131 kb</strong>
                  </div>
                </div>
              </Panel>

            </div>
          </section>

          <section id="retention" className="pd-section">
            <SectionHead
              index="06"
              label="retention"
              title="who comes back"
              meta="8 cohorts"
            />

            <Readouts
              items={[
                { label: "d7 return", value: retention.returning.d7, note: "of new ponds", tone: "mint" },
                { label: "d30 return", value: retention.returning.d30, note: "of new ponds", tone: "mint" },
                {
                  label: "w4 / activated",
                  value: "58%",
                  note: "first drop < 1h",
                  tone: "signal",
                },
                {
                  label: "w4 / never activated",
                  value: "11%",
                  note: "no first drop",
                  tone: "rose",
                },
                {
                  label: "resurrected",
                  value: retention.returning.resurrected,
                  note: "returned after 30d dark",
                },
              ]}
            />

            <div className="pd-grid pd-grid--retention">
              <Panel
                className="pd-span-12"
                title="weekly cohorts"
                tag="aggregate"
                meta="week 0–6 / new ponds"
              >
                <CohortTable />
                <div className="pd-cohort-notes">
                  <div>
                    <span>w1 median</span>
                    <strong>50%</strong>
                  </div>
                  <div>
                    <span>w4 median</span>
                    <strong>21%</strong>
                  </div>
                  <div>
                    <span>cohorts shown</span>
                    <strong>8</strong>
                  </div>
                  <div>
                    <span>week 6 still open</span>
                    <strong>2</strong>
                  </div>
                </div>
              </Panel>

              <Panel
                className="pd-span-6"
                title="activation by source"
                tag="opt-in aggregate"
                meta="new ponds / 30d"
              >
                <ActivationTable rows={retention.bySource} label="source" unit="ponds" />
              </Panel>

              <Panel
                className="pd-span-6"
                title="activation by provider"
                tag="aggregate"
                meta="new ponds / 30d"
              >
                <ActivationTable rows={retention.byProvider} label="provider" unit="ponds" />
              </Panel>
            </div>
          </section>

          <section id="live" className="pd-section pd-section--live">
            <SectionHead
              index="07"
              label="live"
              title="the pond, right now"
              meta="sample stream"
            />

            <div className="pd-livebar">
              <span className="pd-live">
                <i />
                live
              </span>
              <div className="pd-livebar__stat">
                <span>active now</span>
                <strong>{live.activeNow}</strong>
              </div>
              <div className="pd-livebar__stat">
                <span>events / min</span>
                <strong>{live.eventsPerMin}</strong>
              </div>
              <div className="pd-livebar__stat">
                <span>last event</span>
                <strong>{live.lastEvent}</strong>
              </div>
            </div>

            <div className="pd-grid pd-grid--live">
              <Panel
                className="pd-span-8"
                title="event stream"
                tag="anonymous"
                meta="last 2 min"
              >
                <div className="pd-event-table">
                  <div className="pd-event-table__head" aria-hidden="true">
                    <span>time</span>
                    <span>board</span>
                    <span>event</span>
                    <span>surface</span>
                    <span>detail</span>
                  </div>
                  {events.map((row, index) => (
                    <div className="pd-event-row" key={`${row.time}-${row.event}-${index}`}>
                      <span className="pd-event-row__time">{row.time}</span>
                      <span className="pd-event-row__board">{row.board}</span>
                      <span className={`pd-event pd-tone--${row.tone}`}>
                        <i className="pd-event__dot" />
                        {row.event}
                      </span>
                      <span className="pd-event-row__surface">{row.surface}</span>
                      <span className="pd-event-row__detail">{row.detail}</span>
                    </div>
                  ))}
                </div>
                <div className="pd-stream-foot">
                  <span>sampled events · no plaintext content</span>
                  <span>clock · utc</span>
                </div>
              </Panel>

              <Panel className="pd-span-4" title="active boards" meta="last 10 min">
                <div className="pd-boardlist">
                  <div className="pd-boardlist__head" aria-hidden="true">
                    <span>board</span>
                    <span>drops</span>
                    <span>sync</span>
                  </div>
                  {live.activeBoards.map((board) => (
                    <div className="pd-boardlist__row" key={board.board}>
                      <span className={`pd-dot pd-dot--${board.status === "retry" ? "amber" : "mint"}`} />
                      <span className="pd-boardlist__id">{board.board}</span>
                      <span>{board.drops}</span>
                      <span className={board.status === "retry" ? "pd-tone--amber" : undefined}>
                        {board.sync}
                      </span>
                    </div>
                  ))}
                </div>
              </Panel>

            </div>
          </section>

          <footer className="pd-footer">
            <div className="pd-footer__brand">
              <BrandMark size={18} />
              <span>
                pond<span className="pd-brand__dot">.</span>
              </span>
            </div>
            <div className="pd-footer__meta">
              <span>sample data</span>
              <Link href="/">← back to pond</Link>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
