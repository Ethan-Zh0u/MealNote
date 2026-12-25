// Adult reference values used by the daily nutrition screen.
export const references = { protein: 60, carbs: 250, fat: 60, sugar: 90, fiber: 25, sodium: 2000, caffeine: 400 };

export function dailyAdvice(summary, weight, waterGoal, lang = 'en', { specificOnly = false, proteinGoal: customProtein } = {}) {
  const zh = lang === 'zh';
  const value = key => summary[key].value;
  const present = key => summary[key].known > 0;
  const complete = key => present(key) && summary[key].known === summary[key].total;
  const proteinGoal = customProtein > 0 ? customProtein
    : weight > 0 ? Math.max(40, Math.round(weight / 5) * 5) : references.protein;
  if (!['kcal', 'protein', 'carbs', 'fat', 'sugar', 'sodium', 'caffeine'].some(key => present(key) && value(key) > 0)) {
    if (specificOnly) return [];
    return [zh
      ? '记录餐食后，这里会根据当天已填写的摄入量给出建议。'
      : 'Log a meal to see daily suggestions based on your recorded intake.'];
  }
  const suggestions = [];
  if (present('caffeine') && value('caffeine') >= 320) suggestions.push(value('caffeine') >= 400
    ? (zh
      ? '已记录的咖啡因达到多数健康成年人每日 400 mg 的一般参考值。后续可以选白水或无咖啡因饮品。'
      : 'Recorded caffeine reached the 400 mg general daily reference for most healthy adults. Consider water or caffeine-free drinks next.')
    : (zh
      ? '已记录的咖啡因接近多数健康成年人每日 400 mg 的一般参考值。后续可以选低因或无咖啡因饮品。'
      : 'Recorded caffeine is close to the 400 mg general daily reference for most healthy adults. Consider decaf or caffeine-free drinks next.'));
  if (present('sodium') && value('sodium') >= 1600) suggestions.push(zh
    ? '已记录的钠接近或超过 2,000 mg 参考线。下一餐可以少放酱汁、少喝浓汤。'
    : 'Recorded sodium is near or above the 2,000 mg reference. Go lighter on sauces and rich broths for your next meal.');
  if (present('fat') && value('fat') > 69) suggestions.push(zh
    ? '已记录的脂肪高于日参考值。下一餐可以选清蒸、水煮或少油做法。'
    : 'Recorded fat is above the daily reference. Consider steamed, boiled, or lower-oil options next.');
  if (present('sugar') && value('sugar') > 50) suggestions.push(zh
    ? '总糖包含牛奶和整果里的天然糖。可以回看甜饮和甜品的份量，找出主要来源。'
    : 'Total sugar includes natural sugars from milk and whole fruit. Review sweet drinks and desserts to spot the main sources.');
  if (present('protein') && value('protein') >= proteinGoal) suggestions.push(zh
    ? '已记录的蛋白质达到当天参考量。'
    : 'Recorded protein reached today\'s reference amount.');
  else if (complete('protein') && value('kcal') >= 800) suggestions.push(zh
    ? '下一餐可以搭配豆制品、蛋、鱼或其他蛋白质来源。'
    : 'Consider adding tofu, eggs, fish, or another protein source in your next meal.');
  if (present('fiber') && value('fiber') >= references.fiber) suggestions.push(zh
    ? '已记录的膳食纤维达到当天参考量。'
    : 'Recorded dietary fiber reached today\'s reference amount.');
  if (complete('carbs') && value('carbs') < 85 && value('kcal') >= 800) suggestions.push(zh
    ? '如果后续有运动，可以按平时的需求搭配主食或水果。'
    : 'If you plan to train later, consider adding grains or fruit as needed.');
  if (waterGoal > 0 && complete('fluid') && value('fluid') < waterGoal / 2 && value('sodium') >= 1500) suggestions.push(zh
    ? '饮水量还没有达到目标的一半，可以回看是否有饮水漏记。'
    : 'Fluid intake is still below half your goal. Check whether any water logs are missing.');
  if (specificOnly) return suggestions;
  if (['protein', 'carbs', 'fat', 'sugar', 'fiber', 'sodium'].some(key => summary[key].known < summary[key].total)) {
    suggestions.push(zh
      ? '部分项目缺少营养值，当前小计只包含已有记录。'
      : 'Some entries have missing nutrition fields; totals include recorded values only.');
  }
  return suggestions.length ? suggestions : [zh
    ? '回看这一天的餐食记录，再按你的活动和训练安排选择下一餐。'
    : 'Review today\'s entries and plan your next meal around your activity and training.'];
}
