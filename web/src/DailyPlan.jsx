import React from 'react';
import { dailyAdvice, references } from '../shared/advice.js';
import { summarize } from '../shared/nutrition.js';
import { nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { Disclosure, Meta, number } from './ui.jsx';

export function NutrientChart({ total, metrics, weight, onCaffeine, detailed = false }) {
  const { lang, tr } = useI18n();
  return <div className="nutrient-bars" style={{ '--columns': metrics.length }}>
    {metrics.map(key => {
      const { value, known, total: count } = total[key];
      const ref = key === 'protein' && weight > 0 ? Math.max(40, Math.round(weight / 5) * 5) : references[key];
      const label = nutrientLabel(key, lang);
      const unit = nutrientUnit(key, lang);
      const content = <>
        <strong>{number(known ? value : null)}{known > 0 && known < count && '*'}</strong>
        <b aria-hidden="true" className={known ? 'track' : 'track unknown'}><i style={{ height: `${known ? Math.min(100, value * 100 / ref) : 0}%` }} /></b>
        <span>{label}</span><small>{detailed ? `${ref} ${unit}` : unit}</small>
      </>;
      const description = `${label} · ${known ? number(value) + ' ' + unit : tr('Unknown', '未知')} · ${tr('reference', '参考刻度')} ${ref} ${unit}`;
      return key === 'caffeine' && onCaffeine
        ? <button className="bar" key={key} aria-label={description} title={description} onClick={onCaffeine}>{content}</button>
        : <div className="bar" key={key} title={description} aria-label={description}>{content}</div>;
    })}
  </div>;
}

export function DailyOverview({ day, rows, settings, showChart, onCaffeine }) {
  const { lang, tr } = useI18n();
  const total = summarize(rows);
  const partial = Object.values(total).some(metric => metric.known < metric.total);
  return <>
    <header className="plan-heading"><Meta>{day}</Meta>
      <p>{dailyAdvice(total, settings.weight, settings.waterGoal, lang)[0]}</p>
    </header>
    <Disclosure title={tr('Daily nutrition', '每日营养摄入')} defaultOpen={showChart} className="plan-chart">
      <div className="chart-totals"><span>{tr('Energy', '热量')} <b>{number(total.kcal.known ? total.kcal.value : null)} {nutrientUnit('kcal', lang)}</b></span>
        <span>{tr('Fluid', '饮水')} <b>{number(total.fluid.known ? total.fluid.value : null)} mL</b></span>
        {total.creatine.value > 0 && <span>{nutrientLabel('creatine', lang)} <b>{number(total.creatine.value)} g</b></span>}
      </div>
      <NutrientChart detailed total={total} metrics={['protein', 'carbs', 'fat', 'fiber']} weight={settings.weight} />
      <NutrientChart detailed total={total} metrics={['sugar', 'sodium', 'caffeine']} onCaffeine={onCaffeine} />
      <Meta>{tr('Intake is above each bar. The reference is below it. A dash means unknown.', '柱顶是已记摄入量，柱底是参考刻度。横线表示未知。')}</Meta>
      {partial && <Meta>{tr('* Some items have missing values.', '* 部分条目缺少数值。')}</Meta>}
    </Disclosure>
  </>;
}
