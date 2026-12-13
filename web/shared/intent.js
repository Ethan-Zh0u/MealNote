import { isHypothetical } from './nutrition.js';

// Explicit instructions outrank a guessed model route. In particular the
// user can save a shortcut while declining to log an intake.
export const noRecordRequest = /(?:不用|不要|别|先不|不想|无需)(?:再|帮我|给我)?\s*(?:把[^，,。!?？]{1,40})?(?:记录|记|计入|算进|添加)|只(?:是)?(?:问问|想了解|看看|查查)|(?:只|仅)(?:建|创建|存|保存).*(?:标签|常用|配方|快捷)|\b(?:don['’]t|do not|no need to) (?:log|record|add)\b/i;
const noEdit = /(?:别|不要|不用|先不|取消|无需)(?:再|帮我|给我)?\s*(?:把[^，,。!?？]{1,40})?(?:动|改|更改|修改|调整|删|移除|去掉|替换|覆盖)|\b(?:don['’]t|do not|no need to) (?:change|edit|update|delete|remove|replace)\b/i;
const noShortcut = /(?:别|不要|不用|先不|取消)(?:帮我|给我)?(?:建|创建|存|保存)|\b(?:don['’]t|do not|no need to) (?:save|create)\b/i;
const denied = /(?:没(?:有)?|不曾|并未|尚未)(?:[吃喝用](?!完)|摄入)|\b(?:didn['’]?t|did not|haven['’]?t|have not|never) (?:eat|drink|have|take|consume|ate|eaten|drunk|had|taken|consumed)\b/i;
const query = /多少|几勺|几克|怎么样|怎么喝|合适吗|好不好|可以吗|够不够|能不能|吃了什么|喝了什么|有没有记|记过.{0,30}(?:吗|[?？])|(?:记|录|存|删)了?吗|为何|为什么|\b(?:how (?:many|much)|what (?:is|are|did|have)|can i drink|did i|have i|why)\b/i;
const direct = /(?:帮|给)我(?:补?记|记录|改|删|加|存|建)|请(?:记录|修改|删除)|^(?:please )?(?:log|record|change|delete|add)\b|\b(?:could|can|would) you (?:please )?(?:log|record|change|delete|add)\b/i;
const exploratory = /(?:就|只是?|随便|随口)(?:随口)?问(?:问|一下|下)|打个比方|举个例子|\b(?:just curious|(?:just|only) (?:asking|an example))\b/i;

export function journalIntent(question) {
  const hypothetical = isHypothetical(question);
  const reading = exploratory.test(question) || (!direct.test(question.trim()) && query.test(question));
  const declined = noRecordRequest.test(question);
  const refusedEdit = noEdit.test(question);
  const refusedShortcut = noShortcut.test(question);
  const notConsumed = denied.test(question);
  return {
    readOnly: hypothetical || reading || refusedEdit,
    noIntake: declined || notConsumed,
    noShortcut: refusedShortcut,
    suppressLogOffer: hypothetical || declined || refusedEdit || refusedShortcut || notConsumed || reading,
  };
}

export function suggestsWrite(label) {
  return /(?:帮|给)我(?:记|存|改|删)|^(?:记录|记一|存为|创建|删|改成|确认|保存|添加|(?:please )?(?:log|record|save|delete|add|change)\b)/i.test(label.trim());
}
