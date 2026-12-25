import React from 'react';
import { ChevronRight } from 'lucide-react';
import { dailyAdvice, references } from '../shared/advice.js';
import { summarize } from '../shared/nutrition.js';
import { nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { AskEntry, Meta, number, Top } from './ui.jsx';

const metrics = ['protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine'];
const partial = metric => metric.known > 0 && metric.known < metric.total;
const value = metric => number(metric.known ? metric.value : null) + (partial(metric) ? '*' : '');

export function DailyOverview({ day, rows, settings, close, ask, localOnly, onCaffeine, onWater }) {
  const { lang, tr } = useI18n();
  const total = summarize(rows);
  const proteinRef = settings.proteinGoal > 0
    ? settings.proteinGoal
    : settings.weight > 0 ? Math.max(40, Math.round(settings.weight / 5) * 5) : references.protein;
  const advice = dailyAdvice(total, settings.weight, settings.waterGoal, lang, {
    specificOnly: true,
    proteinGoal: settings.proteinGoal,
  });
  const shown = total.creatine.value > 0 ? [...metrics, 'creatine'] : metrics;
  const incomplete = [...shown, 'kcal', 'fluid'].some(key => partial(total[key]));
  const kcalRatio = settings.kcalGoal > 0 && total.kcal.known ? total.kcal.value / settings.kcalGoal : 0;
  return <section className="screen nutrition-overview">
    <Top title={tr('Nutrition', '营养详情')} day={!rows.length ? day : undefined} back={close} />
    {rows.length ? <>
      <div className="sheet nutrition-hero">
        <div className="nutrition-hero-meta">
          <h2>{day}</h2><small>{tr(rows.length + ' logged', '已记 ' + rows.length + ' 笔')}</small>
        </div>
        <div className="energy-figure">
          <strong>{value(total.kcal)}</strong>
          <span>{nutrientUnit('kcal', lang)}{settings.kcalGoal > 0 ? ` / ${number(settings.kcalGoal)}` : ''}</span>
        </div>
        {settings.kcalGoal > 0 && total.kcal.known > 0 && <span className="nutrient-track" data-tone={kcalRatio > 1 ? 'over' : 'energy'}
          role="img" aria-label={tr('Calorie progress ', '热量进度 ') + Math.round(kcalRatio * 100) + '%'}
          style={{ '--ratio': Math.min(1, Math.max(0, kcalRatio)) }}><i /></span>}
        <button type="button" className="nutrition-fluid" onClick={onWater}>
          <span>{tr('Fluids', '饮水')}</span><strong>{value(total.fluid)} mL</strong><ChevronRight size={17} />
        </button>
      </div>
      <div className="nutrient-table">
        {shown.map(key => {
          const metric = total[key];
          const ref = key === 'protein' ? proteinRef : references[key];
          const label = nutrientLabel(key, lang);
          const unit = nutrientUnit(key, lang);
          const ratio = ref && metric.known ? metric.value / ref : 0;
          const tone = key === 'protein' ? (ratio >= 1 ? 'met' : 'ink') : ratio > 1 ? 'over' : 'ink';
          const content = <>
            <span className="nutrient-name">{label}{key === 'caffeine' && <ChevronRight size={16} aria-hidden="true" />}</span>
            <span className="nutrient-amount">
              <strong>{metric.known ? value(metric) + ' ' + unit : '—'}</strong>
              <small><span className="sr-only">{tr('Reference ', '参考值 ')}</span>{ref ? '/ ' + number(ref) + ' ' + unit : ''}</small>
            </span>
            {ref && !!metric.known && <span className="nutrient-track" data-tone={tone} aria-hidden="true"
              style={{ '--ratio': Math.min(1, Math.max(0, ratio)) }}>
              <i />
            </span>}
          </>;
          return key === 'caffeine'
            ? <button type="button" className="nutrient-line" data-nutrient={key} key={key} onClick={onCaffeine}>{content}</button>
            : <div className="nutrient-line" data-nutrient={key} key={key}>{content}</div>;
        })}
      </div>
      {(incomplete || shown.some(key => !total[key].known)) && <Meta>
        {incomplete && tr('* Includes known values only. ', '* 仅合计已有数据。')}
        {shown.some(key => !total[key].known) && tr('A dash means no data. Reference values are general adult guides.', '横线表示暂无数据。参考值为成年人一般参考。')}
      </Meta>}
      {advice[0] && <p className="daily-note">{advice[0]}</p>}
    </> : <div className="empty">
      <p>{tr('No confirmed entries for this day yet.', '这一天还没有已确认的记录。')}</p>
    </div>}
    <AskEntry onClick={ask}>{!rows.length ? tr('Tell me what you had.', '说说这一天吃了什么。')
      : localOnly ? tr('Check calories or protein for the day.', '查这天的热量或蛋白质。')
        : tr('Ask about these meals or plan your next one.', '问问这一天吃得怎么样。')}</AskEntry>
  </section>;
}
