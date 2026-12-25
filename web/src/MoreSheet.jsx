import React, { useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { LogIcon } from './LogIcon.jsx';
import { useI18n } from './i18n.js';
import { ReviewSheet } from './ui.jsx';

export function MoreSheet({ onDismiss, onUsuals, onManual, onWater, onDrinks, onSupplements, onEvidence, onLabel }) {
  const { tr } = useI18n();
  const handoff = useRef(false);
  const groups = [
    [
      { key: 'usuals', icon: 'usuals', title: tr('My usuals', '我的常用'), desc: tr('Meals, drinks and supplements', '常吃的餐食、饮品和补剂'), run: onUsuals },
      { key: 'manual', icon: 'manual', title: tr('Log manually', '手动记一笔'), desc: tr('Search the food list or enter values', '查食物库，或自己填写'), run: onManual },
    ],
    [
      { key: 'water', icon: 'water', title: tr('Water', '记饮水'), desc: tr('Cups, bottles and your daily goal', '杯型快记与每日目标'), run: onWater },
      { key: 'drinks', icon: 'drinks', title: tr('Drinks', '记饮品'), desc: tr('Coffee, tea and drink labels', '咖啡、茶饮和杯贴识别'), run: onDrinks },
      { key: 'supplements', icon: 'supplements', title: tr('Supplements', '记补剂'), desc: tr('Protein powder, creatine and more', '蛋白粉、肌酸等'), run: onSupplements },
    ],
    [
      { key: 'evidence', icon: 'evidence', title: tr('Photo or order', '相册与订单'), desc: tr('A saved meal photo or a receipt', '已有的餐图或订单截图'), run: onEvidence },
      { key: 'label', icon: 'label', title: tr('Scan label', '拍营养表'), desc: tr('Read a package nutrition label', '识别包装上的营养成分表'), run: onLabel },
    ],
  ];
  return <ReviewSheet className="more-sheet" title={tr('More ways to log', '更多记录方式')}
    dismiss={tr('Close', '关闭')} onDismiss={onDismiss} handoffRef={handoff}>
    {groups.map((group, i) => <div className="more-group" key={i}>
      {group.map(item => <button key={item.key} type="button" className="more-item"
        data-action={item.key} aria-label={item.title}
        onClick={() => { handoff.current = true; item.run(); }}>
        <span className="more-item-icon" data-icon={item.icon}><LogIcon icon={item.icon} size={22} /></span>
        <span className="more-item-copy">
          <strong>{item.title}</strong>
          <small>{item.desc}</small>
        </span>
        <ChevronRight size={18} className="entry-chevron" aria-hidden="true" />
      </button>)}
    </div>)}
  </ReviewSheet>;
}
