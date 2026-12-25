import React, { useLayoutEffect, useRef } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { references } from '../shared/advice.js';
import { nutrientUnit, useI18n } from './i18n.js';
import { LogIcon } from './LogIcon.jsx';
import { play } from './motion.js';
import { number, Rolling } from './ui.jsx';

const isPartial = metric => metric.known > 0 && metric.known < metric.total;
const figure = value => value == null ? '—' : value >= 100 ? number(Math.round(value)) : number(Math.round(value * 10) / 10);
const fill = ratio => ratio > 0 ? Math.min(1, Math.max(0.02, ratio)) : 0;

// One calm card: energy first, the three macros as equals, water with its own
// quick action. Colour only marks a met goal, an excess or water.
export function HomeNutrientChart({ title, summary, settings, onNutrition, onWater, onQuickWater, waterBusy, isToday = true, ready = true, day, children }) {
  const { lang, tr } = useI18n();
  const kcalGoal = settings.kcalGoal > 0 ? settings.kcalGoal : null;
  const kcalRef = kcalGoal ?? 2000;
  const proteinRef = settings.proteinGoal > 0
    ? settings.proteinGoal
    : settings.weight > 0 ? Math.max(40, Math.round(settings.weight / 5) * 5) : references.protein;
  const waterGoal = settings.waterGoal > 0 ? settings.waterGoal : null;
  const waterRef = waterGoal ?? 2000;

  const kcal = summary.kcal.value;
  const hasAny = ['kcal', 'protein', 'carbs', 'fat', 'fluid'].some(key => summary[key].known > 0 && summary[key].value > 0);
  const kcalRatio = kcal != null ? kcal / kcalRef : 0;
  const remaining = kcalGoal && kcal != null ? Math.round(kcalGoal - kcal) : null;
  const macros = [
    { key: 'protein', label: tr('Protein', '蛋白质'), ref: proteinRef, goal: true, custom: settings.proteinGoal > 0 },
    { key: 'carbs', label: tr('Carbs', '碳水'), ref: references.carbs },
    { key: 'fat', label: tr('Fat', '脂肪'), ref: references.fat },
  ];
  const water = summary.fluid.value;
  const waterRatio = water != null ? water / waterRef : 0;
  // A glass of water lands with a gentle liquid plump; crossing the daily goal
  // emits one subtle expanding ring (pure GPU, non-blocking). Skip cold-start
  // hydration and day switches so only real water additions animate.
  const drop = useRef(null);
  const ring = useRef(null);
  const lastWater = useRef({ water, ready, day });
  useLayoutEffect(() => {
    const prev = lastWater.current;
    lastWater.current = { water, ready, day };
    if (!prev.ready || !ready || prev.day !== day) return;
    if ((water ?? 0) > (prev.water ?? 0)) {
      play(drop.current, [
        { transform: 'translate3d(0, 0, 0) scale(1)' },
        { transform: 'translate3d(0, -1.5px, 0) scale(1.16)', offset: 0.3 },
        { transform: 'translate3d(0, 0, 0) scale(1)' },
      ], 'bouncy');
      if (waterGoal && (prev.water ?? 0) < waterGoal && water >= waterGoal) {
        play(ring.current, [
          { transform: 'scale(0.85)', opacity: 0.55 },
          { transform: 'scale(1.55)', opacity: 0 },
        ], 'smooth');
      }
    }
  }, [water, waterGoal, ready, day]);

  return <div className="nc" data-empty={!hasAny || undefined} role="group" aria-label={tr('Daily nutrient intake', '每日营养摄入')}>
    <div className="nc-top">
      <h2>{title}</h2>
      <button type="button" className="text nutrition-title" onClick={onNutrition}>{tr('Nutrition', '营养详情')}<ChevronRight size={16} /></button>
    </div>
    <button type="button" className="nc-energy" onClick={onNutrition}
      aria-label={tr('Calories ', '热量 ') + (kcal == null ? '—' : number(Math.round(kcal))) + ' ' + nutrientUnit('kcal', lang)}>
      <span className="nc-figure" aria-hidden="true">
        <Rolling value={kcal == null ? '—' : number(Math.round(kcal))} />
        {isPartial(summary.kcal) && <sup>*</sup>}
        <small>{nutrientUnit('kcal', lang)}{kcalGoal ? ` / ${number(kcalGoal)}` : ''}</small>
      </span>
      <span className="nc-remain" data-over={remaining != null && remaining < 0 || undefined} aria-hidden="true">
        {kcal == null ? tr('No calorie data', '暂无热量数据') : !hasAny ? (kcalGoal ? tr('Daily target', '每日目标') : tr('Reference 2,000', '参考 2,000'))
          : remaining == null ? tr('Reference 2,000', '参考 2,000')
          : remaining >= 0 ? tr(`${number(remaining)} left`, `还可摄入 ${number(remaining)}`)
          : tr(`${number(-remaining)} over`, `超出 ${number(-remaining)}`)}
      </span>
      <span className="nc-ring" data-tone={kcalGoal && kcalRatio > 1 ? 'over' : 'energy'} aria-hidden="true">
        <svg viewBox="0 0 100 100">
          <defs>
            <linearGradient id="nc-energy-ink" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#f2a24b" /><stop offset="1" stopColor="#d9502f" />
            </linearGradient>
          </defs>
          <circle className="nc-ring-track" cx="50" cy="50" r="42" />
          <circle className="nc-ring-value" stroke="url(#nc-energy-ink)" cx="50" cy="50" r="42" pathLength="100"
            style={{ strokeDashoffset: 100 - fill(kcalRatio) * 100, opacity: kcalRatio > 0 ? 1 : 0 }} />
        </svg>
        <b>{kcal == null ? '—' : <>{Math.round(kcalRatio * 100)}<small>%</small></>}</b>
      </span>
    </button>
    <div className="nc-macros">
      {macros.map(macro => {
        const metric = summary[macro.key];
        const value = metric.value;
        const ratio = value != null ? value / macro.ref : 0;
        const tone = macro.goal ? (ratio >= 1 ? 'met' : 'ink') : ratio > 1 ? 'over' : 'ink';
        return <button type="button" key={macro.key} className="nc-macro" data-nutrient={macro.key} onClick={onNutrition}>
          <span className="nc-name">{macro.label}{macro.goal && ratio >= 1 && <span className="nc-met" aria-label={tr(' goal met', ' 已达标')}>✓</span>}</span>
          <span className="nc-val">
            <Rolling value={figure(value)} />{isPartial(metric) && '*'}
            <small>{` / ${number(macro.ref)} g`}</small>
          </span>
          <span className="nc-bar" data-tone={tone} aria-hidden="true"><i style={{ transform: `scaleX(${fill(ratio)})` }} /></span>
          <span className="sr-only">{macro.custom ? tr(' daily goal', ' 每日目标') : tr(' general reference', ' 一般参考值')}</span>
        </button>;
      })}
    </div>
    <div className="nc-water" data-met={waterGoal && waterRatio >= 1 || undefined}>
      <button type="button" className="nc-water-open" onClick={onWater}>
        <span className="nc-drop" ref={drop} aria-hidden="true"><span className="nc-drop-ring" ref={ring} /><LogIcon icon="water" size={20} /></span>
        <span className="nc-water-copy">
          <span className="nc-name">{tr('Water', '饮水')}</span>
          <span className="nc-val">
            <Rolling value={water == null ? '—' : number(Math.round(water))} />{isPartial(summary.fluid) && '*'}
            <small>{waterGoal ? ` / ${number(waterGoal)} mL` : ' mL'}</small>
          </span>
        </span>
        <span className="nc-bar" data-tone="water" aria-hidden="true"><i style={{ transform: `scaleX(${fill(waterRatio)})` }} /></span>
      </button>
      {onQuickWater && <button type="button" className="nc-add-water" disabled={waterBusy} onClick={onQuickWater}
        aria-label={tr('+250 mL', '+250 mL 水')}>
        <Plus size={16} strokeWidth={2.4} aria-hidden="true" />250<span className="nc-unit"> mL</span>
      </button>}
    </div>
    {children}
  </div>;
}
