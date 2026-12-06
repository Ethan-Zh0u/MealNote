import React, { useId } from 'react';
import { useI18n } from './i18n.js';
import { number } from './ui.jsx';

const vessels = {
  250: {
    glass: 'M7 13L27 13L23 38L11 38Z',
    fill: 'M8.28 21L25.72 21L23 38L11 38Z',
    line: [8.28, 21, 25.72, 21],
  },
  500: {
    glass: 'M6 5L28 5L24 38L10 38Z',
    fill: 'M6.97 13L27.03 13L24 38L10 38Z',
    line: [6.97, 13, 27.03, 13],
  },
  550: {
    bottle: 'M13 9V12Q9 15 9 19V37Q9 40 12 40H22Q25 40 25 37V19Q25 15 21 12V9Z',
    cap: [12, 5, 10, 4],
    fillY: 22,
    fillX: [9, 25],
  },
  1500: {
    bottle: 'M13 5V8Q5 11 5 15V37Q5 40 8 40H26Q29 40 29 37V15Q29 11 21 8V5Z',
    cap: [12, 1, 10, 4],
    fillY: 18,
    fillX: [5, 29],
    ribY: 31,
  },
};

/** Hand-drawn cup or bottle icon matching the preset volume. */
export function VesselIcon({ volume }) {
  const clipId = useId();
  const spec = vessels[volume] ?? vessels[250];
  return <svg className="vessel-svg" viewBox="0 0 34 44" aria-hidden="true">
    {spec.glass ? <>
      <path className="vessel-water" d={spec.fill} />
      <path className="vessel-outline" d={spec.glass} />
      <line className="vessel-meniscus" x1={spec.line[0]} y1={spec.line[1]} x2={spec.line[2]} y2={spec.line[3]} />
    </> : <>
      <defs><clipPath id={clipId}><path d={spec.bottle} /></clipPath></defs>
      <g clipPath={`url(#${clipId})`}>
        <rect className="vessel-water" x={spec.fillX[0]} y={spec.fillY} width={spec.fillX[1] - spec.fillX[0]} height={40 - spec.fillY} />
        <line className="vessel-meniscus" x1={spec.fillX[0]} y1={spec.fillY} x2={spec.fillX[1]} y2={spec.fillY} />
      </g>
      <path className="vessel-outline" d={spec.bottle} />
      <rect className="vessel-outline" x={spec.cap[0]} y={spec.cap[1]} width={spec.cap[2]} height={spec.cap[3]} rx="0.8" />
      {spec.ribY && <line className="vessel-outline" x1={spec.fillX[0] + 4} y1={spec.ribY} x2={spec.fillX[1] - 4} y2={spec.ribY} />}
    </>}
  </svg>;
}

const bottlePath = 'M53 24V34Q24 44 24 66V180Q24 194 38 194H94Q108 194 108 180V66Q108 44 79 34V24Z';
const fillSpan = 128; // 194 (floor) - 66 (shoulder)
const ticks = [0.25, 0.5, 0.75, 1];
const sparkleRays = [[18, 58, 10, 52], [16, 70, 8, 70], [114, 58, 122, 52], [116, 70, 124, 70]];

/** Water bottle fill indicator with pour feedback and goal prompt. */
export function WaterBottleProgress({ volume, goal, pour, onSetGoal }) {
  const { tr } = useI18n();
  const clipId = useId();
  const hasGoal = goal > 0;
  const fraction = hasGoal ? Math.min(1, Math.max(0, (volume ?? 0) / goal)) : 0;
  const pct = Math.round(fraction * 100);
  const reached = hasGoal && (volume ?? 0) >= goal;
  const shift = (1 - fraction) * fillSpan;

  return <div className="water-bottle-card" role={hasGoal ? 'region' : undefined}
    aria-label={hasGoal ? tr(`Daily water bottle, ${pct}% of goal`, `当日饮水瓶，已达成 ${pct}%`) : undefined}>
    <div className="water-bottle-wrap">
      <svg className="water-bottle-svg" viewBox="0 0 132 206" aria-hidden="true">
        <defs><clipPath id={clipId}><path d={bottlePath} /></clipPath></defs>
        <path className="bottle-body" d={bottlePath} />
        <g clipPath={`url(#${clipId})`}>
          <g className="bottle-level" style={{ transform: `translateY(${shift}px)` }}>
            <rect className="bottle-water" x="22" y="66" width="88" height="132" />
            {fraction > 0.002 && <line className="bottle-meniscus" x1="24" y1="66" x2="108" y2="66" />}
          </g>
          {pour && hasGoal && <g key={pour.id} className="bottle-pour">
            <line className="bottle-stream" x1="66" y1="34" x2="66" y2={Math.max(48, 66 + shift)} />
            {[56, 70, 84].filter(cy => cy <= 62 + shift).map((cy, index) =>
              <ellipse key={cy} className="bottle-drop" cx={index % 2 === 0 ? 61.5 : 70.5} cy={cy} rx="2.2" ry="2.8" />)}
          </g>}
        </g>
        {ticks.map(mark => {
          const y = 194 - fillSpan * mark;
          const length = mark === 0.5 || mark === 1 ? 11 : 7;
          return <line key={mark} className="bottle-tick" x1={104 - length} y1={y} x2="104" y2={y} />;
        })}
        <path className="bottle-outline" d={bottlePath} />
        <rect className="bottle-cap" x="51" y="10" width="30" height="14" rx="3" />
        <line className="bottle-grip" x1="62" y1="13" x2="62" y2="21" />
        <line className="bottle-grip" x1="70" y1="13" x2="70" y2="21" />
        {reached && sparkleRays.map(([x1, y1, x2, y2], index) =>
          <line key={index} className="bottle-sparkle" x1={x1} y1={y1} x2={x2} y2={y2} />)}
      </svg>
      {pour && hasGoal && <span key={pour.id} className="pour-badge">+{number(pour.added)} mL</span>}
    </div>
    <div className="water-bottle-copy">
      {hasGoal ? <>
        <strong className={reached ? 'reached' : undefined}>{pct}%</strong>
        <span>{reached ? tr('Daily goal reached', '已达成当日目标') : tr('Daily bottle progress', '当日水瓶进度')}</span>
        <small>{reached
          ? `${number(volume)} / ${number(goal)} mL`
          : tr(`${number(Math.max(0, goal - (volume ?? 0)))} mL left`, `还差 ${number(Math.max(0, goal - (volume ?? 0)))} mL`)}</small>
      </> : <>
        <span>{tr('No daily water goal yet', '尚未设置每日饮水目标')}</span>
        <small>{tr('Set a goal to light up bottle progress.', '设置后可点亮水瓶进度与百分比。')}</small>
        <button className="secondary" type="button" onClick={onSetGoal}>{tr('Set goal', '设置目标')}</button>
      </>}
    </div>
  </div>;
}
