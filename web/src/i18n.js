import React, { createContext, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'fittwin-journal-lang';

export function getLang() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'zh' ? 'zh' : 'en';
  } catch {
    return 'en';
  }
}

export function setStoredLang(lang) {
  const next = lang === 'zh' ? 'zh' : 'en';
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch { /* Ignore storage restrictions. */ }
  return next;
}

const decimalEn = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const decimalZh = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const formatNumber = (value, lang = getLang()) => value == null ? '—' : (lang === 'zh' ? decimalZh : decimalEn).format(value);

const nutrientNames = {
  en: {
    kcal: ['Calories', 'kcal'],
    protein: ['Protein', 'g'],
    carbs: ['Carbs', 'g'],
    fat: ['Fat', 'g'],
    sugar: ['Sugar', 'g'],
    fiber: ['Fiber', 'g'],
    sodium: ['Sodium', 'mg'],
    caffeine: ['Caffeine', 'mg'],
    creatine: ['Creatine', 'g'],
    fluid: ['Fluid', 'mL'],
  },
  zh: {
    kcal: ['热量', '千卡'],
    protein: ['蛋白质', 'g'],
    carbs: ['碳水', 'g'],
    fat: ['脂肪', 'g'],
    sugar: ['糖', 'g'],
    fiber: ['纤维', 'g'],
    sodium: ['钠', 'mg'],
    caffeine: ['咖啡因', 'mg'],
    creatine: ['肌酸', 'g'],
    fluid: ['饮品摄入', 'mL'],
  },
};

const skillTranslations = {
  zh: {
    'portion-audit': {
      name: '份量复核',
      purpose: '对比最初估算、实称份量与剩余食物。',
      fields: {},
    },
    'recipe-question': {
      name: '配料核对',
      purpose: '排查照片里可能遗漏的配料或做法细节。',
      fields: {
        recipe: { label: '配料或做法', placeholder: '例如：无糖、用燕麦奶制作' },
      },
    },
  },
};

export function nutrientLabel(key, lang = getLang()) {
  return nutrientNames[lang]?.[key]?.[0] ?? nutrientNames.en[key]?.[0] ?? key;
}

export function nutrientUnit(key, lang = getLang()) {
  return nutrientNames[lang]?.[key]?.[1] ?? nutrientNames.en[key]?.[1] ?? '';
}

export function catalogName(item, lang = getLang()) {
  if (!item) return '';
  return lang === 'zh' && item.nameZh ? item.nameZh : item.name;
}

export function localizeSkill(skill, lang = getLang()) {
  if (lang !== 'zh' || !Object.hasOwn(skillTranslations.zh, skill.id)) return skill;
  const zh = skillTranslations.zh[skill.id];
  if (!zh) return skill;
  return {
    ...skill,
    name: zh.name,
    purpose: zh.purpose,
    fields: skill.fields.map(field => ({
      ...field,
      ...(zh.fields[field.id] ?? {}),
    })),
  };
}

export function tr(en, zh, lang = getLang()) {
  return lang === 'zh' ? zh : en;
}

const LanguageContext = createContext({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
  tr: (en, zh) => en,
});

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(getLang);

  const setLang = next => {
    const resolved = setStoredLang(next);
    setLangState(resolved);
  };
  const toggleLang = () => setLang(lang === 'en' ? 'zh' : 'en');

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
    document.title = lang === 'zh' ? 'FitTwin 餐记' : 'FitTwin Food Journal';
  }, [lang]);

  return React.createElement(
    LanguageContext.Provider,
    { value: { lang, setLang, toggleLang, tr: (en, zh) => (lang === 'zh' ? zh : en) } },
    children,
  );
}

export function useI18n() {
  return useContext(LanguageContext);
}
