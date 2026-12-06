export function parseSkill(value) {
  if (!value || typeof value !== 'object' || !/^[a-z0-9][a-z0-9._-]{1,79}$/i.test(value.id ?? '') ||
      !Number.isSafeInteger(value.version) || value.version < 1 ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100 ||
      typeof value.instruction !== 'string' || !value.instruction.trim() || value.instruction.length > 2500 ||
      !Array.isArray(value.fields) || value.fields.length > 4) throw new Error('技能文件格式有误。');
  const fields = value.fields.map(field => {
    if (!/^[a-z0-9_-]{1,40}$/i.test(field?.id ?? '') || typeof field.label !== 'string' || field.label.length > 100) {
      throw new Error('技能表单格式有误。');
    }
    return { id: field.id, label: field.label, required: Boolean(field.required), placeholder: String(field.placeholder ?? field.hint ?? '').slice(0, 120) };
  });
  if (new Set(fields.map(field => field.id)).size !== fields.length) throw new Error('技能表单中的字段重复。');
  return { id: value.id, version: value.version, name: value.name, instruction: value.instruction, purpose: String(value.purpose ?? value.summary ?? '').slice(0, 600), fields };
}
