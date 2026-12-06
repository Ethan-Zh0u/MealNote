const sugars = { Unsweetened: 0, '30% sugar': 10, 'Half sugar': 17, '70% sugar': 24, 'Full sugar': 34 };
const milks = {
  Milk: [135, 7.5, 10, 7],
  'Oat milk': [115, 2, 15, 5],
  'Skim milk': [80, 7.8, 11, 0.3],
};

// Same recipe reference and rounding as DrinkNutritionEstimate in the iPhone journal.
export function drinkNutrition(original, volume, shots, sugar, milk) {
  const ratio = volume / (original.served || 1);
  const scale = volume / 350;
  const n = original.nutrition;
  const hasMilk = original.category === 'coffee' || Boolean(original.milk);
  const zero = [0, 0, 0, 0];
  const defaultMilk = milks[original.milk] ?? zero;
  const chosenMilk = hasMilk ? milks[milk] ?? zero : defaultMilk;
  const deltaMilk = chosenMilk.map((value, i) => (value - defaultMilk[i]) * scale);
  const sugarDelta = ((sugars[sugar] ?? 0) - (sugars[original.sugarSetting] ?? 0)) * scale;
  const round = v => Math.max(0, Math.round(v * 10) / 10);
  const defaultMilkSugar = n.sugar == null || !hasMilk ? 0 : Math.min(n.sugar * ratio, defaultMilk[2] * 0.85 * scale);
  const chosenMilkSugar = !hasMilk ? 0 : milk === original.milk ? defaultMilkSugar : chosenMilk[2] * 0.85 * scale;
  const nonMilkSugar = n.sugar == null ? null : Math.max(0, n.sugar * ratio - defaultMilkSugar);
  const adjustedSugar = nonMilkSugar == null ? sugarDelta : Math.max(-nonMilkSugar, sugarDelta);
  const carbs = n.carbs == null ? null : round(n.carbs * ratio + adjustedSugar + deltaMilk[2]);
  const sugarValue = nonMilkSugar == null ? null : round(nonMilkSugar + adjustedSugar + chosenMilkSugar);
  return {
    ...n,
    kcal: n.kcal == null ? null : Math.max(0, Math.round(n.kcal * ratio + adjustedSugar * 4 + deltaMilk[0])),
    caffeine: original.shots != null && shots != null ? Math.max(0, Math.round(shots * (original.caffeinePerShot ??
      (original.shots > 0 ? (n.caffeine ?? 75 * original.shots) / original.shots : 75)))) :
      n.caffeine == null ? null : Math.round(n.caffeine * ratio),
    protein: n.protein == null ? null : round(n.protein * ratio + deltaMilk[1]),
    carbs,
    fat: n.fat == null ? null : round(n.fat * ratio + deltaMilk[3]),
    sugar: sugarValue == null || carbs == null ? sugarValue : Math.min(sugarValue, carbs),
  };
}
