import { fields, plausibleValues, validAmount } from '../shared/nutrition.js';
import { hasExplicitPortion, partOfWhole } from '../shared/portion-text.js';
import { productNames } from './products.js';
import { buildSupplement } from './supplement-actions.js';

const max = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
export const waterContainer = /[瓶杯壶](?:白|矿泉|纯净|饮用)?水|\b(?:bottles?|glass(?:es)?|cups?|mugs?) of (?:plain |mineral )?water\b/i;
const waterVolume = /(?:\d+(?:\.\d+)?|[半一二两三四五六七八九十百千点]+|\b(?:half(?: a)?|one|two|three)[ -])\s*(?:毫升|升|(?:mL|L|cc|oz|fl\.?\s*oz|milliliters?|millilitres?|liters?|litres?|ounces?)(?![a-z]))/i;
const sameServing = /(?:跟|和)(?:上次|刚才|上一(?:杯|瓶))一样|\bsame (?:as last time|as before|size|volume)\b/i;

function extractServedFromFact(factText = '') {
  const match = String(factText).match(/\bserved\s+(\d+(?:\.\d+)?)\s*(mL|g)\b/i);
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase() === 'ml' ? 'mL' : 'g';
  return validAmount(value) && value > 0 ? { value, unit } : null;
}

function portionChange(change) {
  if (!validAmount(change?.value)) return null;
  if (change.kind === 'fraction' && change.value <= 10) return { kind: 'fraction', value: change.value };
  if (change.kind !== 'amount') return null;
  const inputUnit = max(change.unit, 24);
  const unit = inputUnit.toLowerCase() === 'ml' || inputUnit === '毫升' ? 'mL' : inputUnit === '克' ? 'g' : inputUnit;
  if ((unit === 'mL' || unit === 'g') && change.value > 5000) return null;
  const served = validAmount(change.served) && change.served > 0 && change.served <= 5000 ? change.served : undefined;
  return unit ? { kind: 'amount', value: change.value, unit, ...(served != null ? { served } : {}) } : null;
}

function sanitizeLabelUpdate(update) {
  if (!update || !['g', 'mL'].includes(update.basis)) return null;
  const id = max(update.id, 30);
  if (!id) return null;
  const values = {};
  for (const [key] of fields) {
    const val = update.values?.[key];
    if (validAmount(val)) values[key] = Math.round(val * 10) / 10;
  }
  if (!Object.keys(values).length || !plausibleValues(values, 100, update.basis)) return null;
  return {
    id,
    basis: update.basis,
    values,
    ...(validAmount(update.consumed) ? { consumed: update.consumed } : {}),
    ...(validAmount(update.served) && update.served > 0 ? { served: update.served } : {}),
    ...(validAmount(update.servingFraction) && update.servingFraction <= 1 ? { servingFraction: update.servingFraction } : {}),
  };
}

function deleteEntry(op, { items, active }) {
  const id = max(op.deleteEntry?.id ?? op.id, 30);
  if (id && items.some(item => item.id === id)) return { deleteEntry: { id } };
  if (!id && active.length === 1) return { deleteEntry: { id: active[0].id } };
  return null;
}

function removeItem(op, { items }) {
  const id = max(op.removeItem?.id ?? op.id, 30);
  if (id && items.some(item => item.id === id)) return { removeItem: { id } };
  return null;
}

function updateLabel(op, { items }) {
  const lu = sanitizeLabelUpdate(op.labelUpdate ?? op);
  if (lu && items.some(item => item.id === lu.id)) return { labelUpdate: lu };
  return null;
}

function water(op, { question, isMulti, zh }) {
  const waterClause = !isMulti ? question : question.split(/和|还有|以及|[，,、]|\band\b/i).find(part => waterContainer.test(part)) ?? question;
  const ambiguousContainer = waterContainer.test(question) && !waterVolume.test(waterClause) && !sameServing.test(question);
  if (!ambiguousContainer && typeof op.ml === 'number' && Number.isFinite(op.ml) && (op.ml <= 0 || op.ml > 5000)) {
    return {
      answer: zh
        ? '这个饮水量看起来不太符合单次实际摄入，方便告诉我这次实际喝了多少毫升吗？'
        : 'That water amount looks unusually large or invalid for a single log. How many mL did you actually drink?',
      ids: [],
      contextual: true,
      quickReplies: ['250 mL', '330 mL', '500 mL', '1000 mL'],
    };
  }
  if (!ambiguousContainer && validAmount(op.ml) && op.ml > 0 && op.ml <= 5000) {
    return { action: { type: 'water', ml: op.ml } };
  }
  return null;
}

function changePortion(op, { active, items }) {
  const rawChange = op.change ?? op;
  if (rawChange.kind === 'count' && validAmount(rawChange.value) && Number.isInteger(rawChange.value*2) && rawChange.value > 0 &&
      rawChange.value <= 99 && active.some(item => item.id === rawChange.id)) {
    return { change: { id: rawChange.id, kind: 'count', value: rawChange.value } };
  }
  const portion = portionChange(rawChange);
  if (portion && items.some(item => item.id === rawChange.id)) {
    return { change: { ...portion, id: rawChange.id } };
  }
  return null;
}

async function buildMeal(op, { items, zh, lookupProducts, estimate, spend }) {
  const opRoute = op.route || op.type;
  const preset = opRoute === 'preset';
  const targetId = max(op.id, 30);
  const description = max(op.description, 600);
  const id = preset && description && /^(?:preset|meal)-\d+$/.test(targetId) ? '' : targetId;
  const kind = ['food', 'drink', 'both'].includes(op.kind) ? op.kind : preset ? 'drink' : op.kind;
  const existing = items.some(item => item.id === id) || /^(?:preset|meal)-\d+$/.test(id);
  const portion = portionChange(op.portion);
  const validKind = ['food', 'drink'].includes(kind) || (['log', 'append', 'preset'].includes(opRoute) && kind === 'both' && !existing);
  if (validKind && (existing || description) && (opRoute !== 'replace' || (existing && description))) {
    const proposal = { action: { type: opRoute, id, kind, description, ...(portion ? { portion } : {}) } };
    const products = productNames(op.product);
    let estimateNote = description;
    if (opRoute === 'replace' && !portion && !hasExplicitPortion(description, kind)) {
      const targetFact = items.find(item => item.id === id);
      const existingServed = extractServedFromFact(targetFact?.text);
      if (existingServed) {
        estimateNote += zh
          ? `。原记录的整份是 ${existingServed.value} ${existingServed.unit}，请直接按 ${existingServed.value} ${existingServed.unit} 估算更正后的食物或饮品，不要改用默认罐装或瓶装容量。`
          : `. The original full serving is ${existingServed.value} ${existingServed.unit}; estimate the replacement for ${existingServed.value} ${existingServed.unit} instead of a default can/bottle size.`;
      }
    }
    if (products.length && (!existing || opRoute === 'replace')) {
      const found = await lookupProducts(products, zh, spend);
      await spend();
      proposal.estimate = await estimate({ kind, note: estimateNote, source: 'text', preset, spend, lang: zh ? 'zh' : 'en' }, found);
    } else if ((preset || (kind === 'drink' && !existing)) && !existing) {
      await spend();
      proposal.estimate = await estimate({ kind, note: estimateNote, source: 'text', preset, spend, lang: zh ? 'zh' : 'en', allowDrinkFallback: true });
    }
    if (['log', 'append', 'preset'].includes(opRoute) && new Set(proposal.estimate?.items.map(item => item.kind)).size > 1) {
      proposal.action.kind = 'both';
    }
    // Offer capture or manual entry when there is no usable drink estimate.
    if (proposal.estimate?.notFound && kind === 'drink') {
      const drinkName = proposal.estimate.items[0]?.name || description;
      // A replacement or addition belongs to the open meal. Offer its
      // normal review fields instead of starting a separate drink record.
      if (opRoute === 'replace' || opRoute === 'append') {
        proposal.estimate.uncertainties = [zh
          ? '未查到营养数据。可以点开饮品填写营养表，或只记饮用量。'
          : 'Nutrition unavailable. Tap the drink to enter the label or save just the amount.'];
      } else {
        const offlineLookup = proposal.estimate.lookupFailed === true;
        const reason = offlineLookup
          ? (zh ? '联网查询暂时不可用' : 'Web search is temporarily unavailable')
          : (zh ? '查不到这款饮品的营养表' : 'I couldn’t find a nutrition label');
        const status = preset
          ? (zh ? '没有帮你创建空白标签' : 'no shortcut saved')
          : (zh ? '这杯还没记入日记' : 'drink not logged');
        return {
          notFoundDrink: { name: drinkName, kind: preset ? 'preset' : 'drink' },
          answer: zh
            ? `「${drinkName}」${reason}，${status}。可以拍照，或告诉我基底和容量，比如「450 mL 冰拿铁」。`
            : `${reason} for “${drinkName}” · ${status}. Try a photo or describe the drink and size, like “450 mL iced latte”.`,
          ids: [],
          contextual: true,
        };
      }
    }
    if (proposal.estimate?.items?.some(item =>
      (item.served != null && item.served > 5000) || (item.consumed != null && item.consumed > 5000))) {
      return {
        answer: zh
          ? '这个份量看起来超出了单次正常饮食范围，你实际吃了或喝了多少？告诉我真实份量我再帮你记。'
          : 'That portion looks outside a realistic single-serving range. How much did you actually have so I can log it accurately?',
        ids: [],
        contextual: true,
        ...(kind === 'drink' ? { quickReplies: zh ? ['1 瓶 (500 mL)', '1 罐 (330 mL)', '半瓶'] : ['1 bottle (500 mL)', '1 can (330 mL)', 'Half bottle'] } : {}),
      };
    }
    return proposal;
  }
  return null;
}

// The write guard and both dispatch paths use this same allowlist.
// Each handler returns a proposal, a clarification, or null. No handler saves.
const handlers = {
  delete_entry: deleteEntry, remove_item: removeItem, label_update: updateLabel,
  record: changePortion, water,
  supplement: buildSupplement, supplement_preset: buildSupplement,
  log: buildMeal, replace: buildMeal, append: buildMeal, preset: buildMeal,
};

export const isWriteRoute = route => route === 'multi' || Object.hasOwn(handlers, route);

// “One plate, half left” is sufficient for a reviewable ordinary meal
// estimate. Do not require the diner to weigh their original plate.
export function portionedMeal(question) {
  const text = question.normalize('NFKC').replace(/[。!.]+$/,'').trim();
  if (/[?]|不确定|可能|东西|或者|不清楚|打算|帮我查|怎么|不要|别记|没吃过/.test(text)) return null;
  const match = text.match(/^(?:我|今天|今儿|昨晚|昨儿|昨天|前天|中午|晚上|早上|午饭|晚饭|刚才|刚刚|刚)*吃了(?:一|1)?[份碗盘]([^,。]{2,40}),\s*(?:没吃完,\s*)?(?:还|大概|就)?(?:剩(?:下)?了?|吃了)(?:大概|差不多|约)?([^,。]+)$/);
  if (!match || !partOfWhole(match[2]) || /[喝勺瓶杯]|饮料|奶茶|咖啡|蛋白粉/.test(match[1])) return null;
  return {route:'log',kind:'food',description:question};
}

// “I didn't drink the coffee” can be part of a correction to an open meal.
// Never let the exception introduce a new intake, touch a different record,
// or silently turn a line correction into a whole-entry deletion.
export function correctsOpenMeal(operations, active) {
  if (!Array.isArray(operations) || operations.length < 2 || operations.length > 3) return false;
  const ids = operations.map(op => {
    if (op?.route === 'record') return op.change?.id;
    if (op?.route === 'remove_item') return op.removeItem?.id ?? op.id;
    return null;
  });
  return ids.every(id=>id && active.some(item=>item.id === id)) && new Set(ids).size === ids.length &&
    operations.some(op=>op.route === 'remove_item') && operations.some(op=>op.route === 'record');
}

export function buildOperation(op, context) {
  const type = op?.route || op?.type;
  if (typeof type !== 'string' || !Object.hasOwn(handlers, type)) return null;
  return handlers[type](op, context);
}
