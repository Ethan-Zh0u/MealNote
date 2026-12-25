import React, { useId } from 'react';
import { ChevronRight, Check } from 'lucide-react';
import { useI18n } from './i18n.js';
import { number } from './ui.jsx';
import { localDay } from './local.js';

// Hand-drafted everyday glassware & sculptural carafe illustrations matching
// MealNote's warm pen-and-wash stationery aesthetic.
const WAVE = (y, x0 = 4, x1 = 48) =>
  `M${x0} ${y} C${x0 + 7} ${y - 1.6} ${x0 + 14} ${y + 1.6} ${x0 + 22} ${y} S${x1 - 7} ${y - 1.6} ${x1} ${y}`;

const VESSELS = {
  250: {
    body: 'M11.5 20 L14.8 54.2 Q15.3 57.5 18.8 57.5 L33.2 57.5 Q36.7 57.5 37.2 54.2 L40.5 20 Z',
    level: 36,
    detail: (
      <>
        <path d="M15.6 25 L17.4 50" />
        <path d="M13.2 52.6 Q26 55.6 38.8 52.6" opacity=".55" />
        <ellipse cx="26" cy="20" rx="14.5" ry="1.6" opacity=".6" />
      </>
    ),
  },
  500: {
    body: 'M13.5 7 L16.6 56 Q17 59.5 20.6 59.5 L31.4 59.5 Q35 59.5 35.4 56 L38.5 7 Z',
    level: 22,
    detail: (
      <>
        <path d="M17.6 12 L19.6 52" />
        <path d="M15.4 47.5 Q26 49.8 36.6 47.5" opacity=".45" />
        <ellipse cx="26" cy="7" rx="12.5" ry="1.4" opacity=".6" />
      </>
    ),
  },
  550: {
    body: 'M21.5 13 L21.5 16.2 C21.5 19 15 20.5 15 25.5 L15 55.5 Q15 59.5 19 59.5 L33 59.5 Q37 59.5 37 55.5 L37 25.5 C37 20.5 30.5 19 30.5 16.2 L30.5 13 Z',
    level: 30,
    cap: (
      <>
        <rect x="20.2" y="6" width="11.6" height="7.4" rx="1.8" />
        <path d="M31.6 8.2 C37 7.6 38.4 13 34.4 14.6" />
        <path d="M23.6 7.8 V11.6 M26 7.8 V11.6 M28.4 7.8 V11.6" opacity=".55" />
      </>
    ),
    detail: (
      <>
        <path d="M18.6 28 V53" />
        <path d="M15 32 H37 M15 50 H37" opacity=".4" />
      </>
    ),
  },
  1500: {
    body: 'M15.6 4.6 Q18.6 6.8 21 6.8 L31.6 6.8 L31 15.6 C40.6 21.4 43 29.6 43 38.6 C43 52.6 35.6 59.6 26 59.6 C16.4 59.6 9 52.6 9 38.6 C9 29.6 11.4 21.4 21 15.6 L20.6 9.6 Q17.2 8.4 15.6 4.6 Z',
    level: 31,
    detail: (
      <>
        <path d="M14.4 33 C13.4 39 14 46 17 51" />
        <path d="M36.4 36 H39.4 M37 42 H40.2 M36.4 48 H39.4" />
        <path d="M21 15.6 Q26 17 31 15.6" opacity=".55" />
      </>
    ),
  },
};

export function VesselIcon({ volume, active }) {
  const id = useId();
  const v = VESSELS[volume] ?? VESSELS[250];
  return (
    <svg
      className="vessel-svg"
      viewBox="0 0 52 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={id}>
          <path d={v.body} />
        </clipPath>
      </defs>
      <path className="vessel-glass" stroke="none" d={v.body} />
      <g clipPath={`url(#${id})`}>
        <g key={active} className={active ? 'vessel-picked' : undefined}>
          <path className="water-level" d={`${WAVE(v.level)} L48 64 L4 64 Z`} />
          <path className="water-line" d={WAVE(v.level)} />
        </g>
      </g>
      <path className="vessel-outline" d={v.body} />
      {v.cap && <g className="vessel-cap">{v.cap}</g>}
      <g className="vessel-detail" strokeWidth="1.05">{v.detail}</g>
    </svg>
  );
}

const BOTTLE =
  'M53.5 31.5 L53.5 39 C53.5 47.5 28 51.5 28 68.5 L28 143.5 Q28 154 38.5 154 L89.5 154 Q100 154 100 143.5 L100 68.5 C100 51.5 74.5 47.5 74.5 39 L74.5 31.5 Z';

const SURFACE =
  'M-64 0 C-56 -2.6 -48 2.6 -40 0 S-24 -2.6 -16 0 S0 2.6 8 0 S24 -2.6 32 0 S48 2.6 56 0 S64 -1 72 0';

const TICKS = [0.25, 0.5, 0.75, 1];

function WaterBottle({ level, scaled, event }) {
  const id = useId();
  const safe = Math.max(0, Math.min(1, Number(level) || 0));
  const surface = 152 - safe * 93;
  return (
    <svg
      className="water-bottle"
      viewBox="0 0 128 162"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={id}>
          <path d={BOTTLE} />
        </clipPath>
      </defs>

      <ellipse cx="64" cy="156.5" rx="40" ry="3.2" fill="currentColor" stroke="none" opacity=".06" />
      <path className="vessel-glass" stroke="none" d={BOTTLE} />

      <g clipPath={`url(#${id})`}>
        <g className="bottle-level" style={{ transform: `translate3d(64px, ${surface}px, 0)` }}>
          <g key={event?.key} className={event ? 'water-surface moving' : 'water-surface'}>
            <path className="water-level" d={`${SURFACE} L72 114 L-64 114 Z`} />
            <path className="water-line" d={SURFACE} />
            {event && (
              <path
                className="water-ripple"
                pathLength="1"
                d="M-17 4.5 A17 3.2 0 1 0 17 4.5 A17 3.2 0 1 0 -17 4.5"
              />
            )}
          </g>
        </g>
      </g>

      {scaled && (
        <g>
          {TICKS.map(f => {
            const y = 152 - f * 93;
            return (
              <path
                key={f}
                className="vessel-tick"
                strokeWidth={f === 0.5 || f === 1 ? 1.3 : 1}
                d={f === 0.5 || f === 1 ? `M85.5 ${y} H95` : `M89.5 ${y} H95`}
              />
            );
          })}
        </g>
      )}

      <path className="vessel-outline" d={BOTTLE} />

      <g className="vessel-cap">
        <path d="M50.5 31.5 L50.5 16 Q50.5 11.5 55 11.5 L73 11.5 Q77.5 11.5 77.5 16 L77.5 31.5 Z" />
        <path d="M49 31.5 H79" />
        <path d="M56 16 V27.5 M61.3 16 V27.5 M66.7 16 V27.5 M72 16 V27.5" strokeWidth="1.1" opacity=".48" />
      </g>

      <g className="vessel-detail" strokeWidth="1.1">
        <path d="M35.5 74 C33.8 92 33.8 118 35.5 140" />
        <path d="M39.5 80 C38.8 86 38.8 92 39.5 96" opacity=".6" />
        <path d="M38 58.5 C44 54 52 51.5 56 49" opacity=".55" />
        <path d="M55.5 34.5 V40" opacity=".5" />
      </g>
    </svg>
  );
}

export function WaterOverview({ day, summary, plain, drinks, goal, event, setGoal }) {
  const { tr } = useI18n();
  const unknown = summary.value == null;
  const partial = summary.known < summary.total;
  const shown = summary.value;
  const fraction = goal > 0 && !unknown ? Math.min(1, shown / goal) : 0;
  const percent = fraction >= 1 ? 100 : Math.min(99, Math.round(fraction * 100));
  const title = day && day !== localDay() ? day : tr('Today’s fluids', '今日饮水');
  const total = unknown ? tr('Volume unknown', '水量未知') : number(summary.value) + ' mL';
  return <div className="water-overview">
    <WaterBottle level={goal > 0 ? fraction : shown > 0 ? .58 : 0} scaled={goal > 0} event={event} />
    <div className="water-copy">
      <span>{title}{partial && !unknown && tr(' · Known', ' · 已知')}</span>
      <strong aria-hidden="true" className={unknown ? 'volume-missing' : ''}>
        {unknown ? total : <>{number(shown)} <small>mL</small></>}
      </strong>
      <span className="sr-only" role="status" aria-live="polite">{title} {total}</span>
      <button type="button" onClick={setGoal}>
        {goal > 0 ? <>{fraction >= 1 && <Check size={15} />}{tr('Goal', '目标')} {number(goal)} mL{!unknown && ' · ' + percent + '%'}</> : tr('Set goal', '设置目标')}
        <ChevronRight size={15} />
      </button>
    </div>
    <div className="water-split">
      <span>{tr('Water', '白水')} <b>{number(plain)} mL</b></span>
      <span>{tr('Drinks', '饮品')} <b>{drinks == null ? tr('Unknown', '未知') : number(drinks) + ' mL'}</b></span>
    </div>
  </div>;
}
