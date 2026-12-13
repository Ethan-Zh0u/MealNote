import React, { useId } from 'react';
import { ChevronRight, Check } from 'lucide-react';
import { useI18n } from './i18n.js';
import { number } from './ui.jsx';
import { localDay } from './local.js';

// Small line drawings use the same white paper and dark contour as the
// capture guide. At this scale the shoulder and cap distinguish the bottles.
const vessels = {
  250: {
    outline: 'M8 21q18-2 36 0l-4.5 35q-.5 3-3 3h-21q-2.5 0-3-3Z',
    detail: 'M9 23q17 2 34 0M13 55q13 1 26 0',
    level: 33,
  },
  500: {
    outline: 'M11 9q15-2 30 0l-3 47q-.2 3-3 3H17q-2.8 0-3-3Z',
    detail: 'M12 11q14 2 28 0M15 55q11 1 22 0',
    level: 21,
  },
  550: {
    outline: 'M20 14v4c0 3-7 5-7 13v23q0 6 6 6h14q6 0 6-6V31c0-8-7-10-7-13v-4Z',
    detail: 'M13 31h26M13 48h26M21 16h10M23 9v3m6-3v3',
    cap: [18.5,6,15,8],
    level: 26,
  },
  1500: {
    outline: 'M19 12v4c0 2-12 5-12 14v23q0 7 7 7h24q7 0 7-7V30c0-9-12-12-12-14v-4Z',
    detail: 'M20 15h12M23 7v3m6-3v3M8 35q18 2 36 0M8 44q18 2 36 0M8 53q18 2 36 0',
    cap: [17,4,18,8],
    level: 24,
  },
};

export function VesselIcon({ volume, active }) {
  const id = useId();
  const { outline, detail, cap, level } = vessels[volume] ?? vessels[250];
  return <svg className="vessel-svg" viewBox="0 0 52 66" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <defs><clipPath id={id}><path d={outline}/></clipPath></defs>
    <path fill="white" stroke="none" d={outline}/>
    <g clipPath={'url(#'+id+')'}>
      <g key={active} className={active ? 'vessel-picked' : undefined}>
        <path className="water-level" d={'M4 '+level+'q11-2 22 0t22 0V63H4'}/>
        <path className="water-line" d={'M4 '+level+'q11-2 22 0t22 0'}/>
      </g>
    </g>
    <path d={outline}/>
    {cap && <rect x={cap[0]} y={cap[1]} width={cap[2]} height={cap[3]} rx="1.6" fill="white"/>}
    <path d={detail} strokeWidth="1.15"/>
  </svg>;
}

const bottle = 'M50 24v8C50 39 28 41 28 59v79q0 13 13 13h46q13 0 13-13V59c0-18-22-20-22-27v-8Z';

function WaterBottle({ level, scaled, event }) {
  const id = useId();
  const surface = 155 - level * 97;
  return <svg className="water-bottle" viewBox="0 0 128 164" strokeLinecap="round" strokeLinejoin="round"
    fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <defs><clipPath id={id}><path d={bottle}/></clipPath></defs>
    <path fill="white" stroke="none" d={bottle}/>
    <g clipPath={'url(#'+id+')'}>
      <g className="bottle-level" style={{ transform: 'translate(64px, '+surface+'px)' }}>
        <g key={event?.key} className={event ? 'water-surface moving' : 'water-surface'}>
          <path className="water-level" d="M-45 0Q-22-4 0 0T45 0V118H-45Z"/>
          <path className="water-line" d="M-45 0Q-22-4 0 0T45 0"/>
          {event && <path className="water-ripple" pathLength="1" d="M-22 7q9-1.6 18 0m7 0 4 .5"/>}
        </g>
      </g>
    </g>
    <path d={bottle}/>
    <path d="M50 29h28m-28 5h28M35 60q0-7 7-11M35 66v3" strokeWidth="1.15"/>
    <rect x="46.5" y="10" width="35" height="14" rx="2.8" fill="white"/>
    <path d="M53 14v6m7-6v6m8-6v6m7-6v6" strokeWidth="1.35"/>
    {scaled && Array.from({length:7},(_,i)=><path key={i} strokeWidth={i%2 ? 1.05 : 1.45}
      d={'M94 '+(58+i*11.625)+'h-'+(i%2 ? 4 : 10)}/>)}
  </svg>;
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
    <WaterBottle level={goal > 0 ? fraction : shown > 0 ? .58 : 0} scaled={goal > 0} event={event}/>
    <div className="water-copy">
      <span>{title}{partial && !unknown && tr(' · Known', ' · 已知')}</span>
      <strong aria-hidden="true" className={unknown ? 'volume-missing' : ''}>
        {unknown ? total : <>{number(shown)} <small>mL</small></>}
      </strong>
      <span className="sr-only" role="status" aria-live="polite">{title} {total}</span>
      <button type="button" onClick={setGoal}>
        {goal > 0 ? <>{fraction >= 1 && <Check size={15}/>}{tr('Goal','目标')} {number(goal)} mL{!unknown && ' · ' + percent + '%'}</> : tr('Set goal', '设置目标')}
        <ChevronRight size={15}/>
      </button>
    </div>
    <div className="water-split">
      <span>{tr('Water', '白水')} <b>{number(plain)} mL</b></span>
      <span>{tr('Drinks', '饮品')} <b>{drinks == null ? tr('Unknown', '未知') : number(drinks) + ' mL'}</b></span>
    </div>
  </div>;
}
