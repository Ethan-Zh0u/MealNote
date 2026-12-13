import React from 'react';
import { ChevronRight } from 'lucide-react';
import { dailyAdvice, references } from '../shared/advice.js';
import { summarize } from '../shared/nutrition.js';
import { nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { AskEntry, Meta, number, Top } from './ui.jsx';

const metrics = ['protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine'];
const partial = metric => metric.known > 0 && metric.known < metric.total;
const value = metric => number(metric.known ? metric.value : null) + (partial(metric) ? '*' : '');

export function DailyOverview({ day, rows, settings, close, ask, onCaffeine, onWater, localOnly }) {
  const { lang, tr } = useI18n();
  const total = summarize(rows);
  const advice = dailyAdvice(total, settings.weight, settings.waterGoal, lang, { specificOnly: true });
  const shown = total.creatine.value > 0 ? [...metrics, 'creatine'] : metrics;
  const incomplete = [...shown, 'kcal', 'fluid'].some(key => partial(total[key]));
  return <section className="screen nutrition-overview">
    <Top title={tr('Nutrition', '营养详情')} back={close} />
    <div className="row"><h2>{day}</h2><small>{tr(rows.length + ' logged', '已记 ' + rows.length + ' 笔')}</small></div>
    {rows.length ? <>
      <div className="row nutrition-lead">
        <div className="energy-figure">
          <strong>{value(total.kcal)}</strong><span>{nutrientUnit('kcal', lang)}</span>
        </div>
        <button type="button" className="text" onClick={onWater}>
          {tr('Fluids ', '饮水 ')}{value(total.fluid)} mL <ChevronRight size={16} />
        </button>
      </div>
      <div className="nutrient-table">
        <div className="nutrient-line nutrient-head" aria-hidden="true">
          <span>{tr('Nutrient', '营养项')}</span><span>{tr('Logged', '已记录')}</span><span>{tr('Reference', '参考值')}</span>
        </div>
        {shown.map(key => {
          const metric = total[key];
          const ref = key === 'protein' && settings.weight > 0
            ? Math.max(40, Math.round(settings.weight / 5) * 5) : references[key];
          const label = nutrientLabel(key, lang);
          const unit = nutrientUnit(key, lang);
          const content = <>
            <span>{label}{key === 'caffeine' && <ChevronRight size={16} aria-hidden="true" />}</span>
            <strong>{metric.known ? value(metric) + ' ' + unit : '—'}</strong>
            <small><span className="sr-only">{tr('Reference ', '参考值 ')}</span>{ref ? number(ref) + ' ' + unit : '—'}</small>
            {ref && !!metric.known && <span className="nutrient-track" aria-hidden="true">
              <i style={{ width: Math.min(100, metric.value * 100 / ref) + '%' }} />
            </span>}
          </>;
          return key === 'caffeine'
            ? <button type="button" className="nutrient-line" key={key} onClick={onCaffeine}>{content}</button>
            : <div className="nutrient-line" key={key}>{content}</div>;
        })}
      </div>
      {(incomplete || shown.some(key => !total[key].known)) && <Meta>
        {incomplete && tr('* Includes known values only. ', '* 仅合计已有数据。')}
        {shown.some(key => !total[key].known) && tr('A dash means no data.', '横线表示暂无数据。')}
      </Meta>}
      {advice[0] && <p className="daily-note">{advice[0]}</p>}
    </> : <p className="daily-note">{tr('No confirmed entries for this day yet.', '这一天还没有已确认的记录。')}</p>}
    <AskEntry onClick={ask}>{!rows.length ? tr('Tell me what you had.', '说说这一天吃了什么。')
      : localOnly ? tr('Check calories or protein for the day.', '查这天的热量或蛋白质。')
        : tr('Ask about these meals or plan your next one.', '问问这一天吃得怎么样。')}</AskEntry>
  </section>;
}
