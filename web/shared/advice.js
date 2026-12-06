// Adult reference values used by the native journal's daily nutrition screen.
export const references = { protein: 60, carbs: 250, fat: 60, sugar: 90, fiber: 25, sodium: 2000, caffeine: 400 };

export function dailyAdvice(summary, weight, waterGoal) {
  const value = key => summary[key].value;
  const present = key => summary[key].known > 0;
  const complete = key => present(key) && summary[key].known === summary[key].total;
  const proteinGoal = weight > 0 ? Math.max(40, Math.round(weight / 5) * 5) : references.protein;
  if (!['kcal', 'protein', 'carbs', 'fat', 'sugar', 'sodium', 'caffeine'].some(key => present(key) && value(key) > 0)) {
    return ['记录餐食后，这里会根据当天已填写的摄入量给出建议。'];
  }
  const suggestions = [];
  if (present('caffeine') && value('caffeine') >= 320) suggestions.push(value('caffeine') >= 400
    ? '已记录的咖啡因达到多数健康成年人每日 400 mg 的一般参考值。后续可以选白水或无咖啡因饮品。'
    : '已记录的咖啡因接近多数健康成年人每日 400 mg 的一般参考值。后续可以选低因或无咖啡因饮品。');
  if (present('sodium') && value('sodium') >= 1600) suggestions.push(
    '已记录的钠接近或超过 2,000 mg 参考线。下一餐可以少放酱汁、少喝浓汤。');
  if (present('fat') && value('fat') > 69) suggestions.push('已记录的脂肪高于日参考值。下一餐可以选清蒸、水煮或少油做法。');
  if (present('sugar') && value('sugar') > 50) suggestions.push(
    '总糖包含牛奶和整果里的天然糖。可以回看甜饮和甜品的份量，找出主要来源。');
  if (present('protein') && value('protein') >= proteinGoal) suggestions.push('已记录的蛋白质达到当天参考量。');
  else if (complete('protein') && value('kcal') >= 800) suggestions.push('下一餐可以搭配豆制品、蛋、鱼或其他蛋白质来源。');
  if (present('fiber') && value('fiber') >= references.fiber) suggestions.push('已记录的膳食纤维达到当天参考量。');
  if (complete('carbs') && value('carbs') < 85 && value('kcal') >= 800) suggestions.push(
    '如果后续有运动，可以按平时的需求搭配主食或水果。');
  if (waterGoal > 0 && value('fluid') < waterGoal / 2 && value('sodium') >= 1500) suggestions.push('饮水量还没有达到目标的一半，可以回看是否有饮水漏记。');
  if (['protein', 'carbs', 'fat', 'sugar', 'fiber', 'sodium'].some(key => summary[key].known < summary[key].total)) {
    suggestions.push('部分项目缺少营养值，当前小计只包含已有记录。');
  }
  return suggestions.length ? suggestions : ['回看这一天的餐食记录，再按你的活动和训练安排选择下一餐。'];
}
