import type { CampaignFormFieldView } from '../constants/presets'

export interface ContactFields {
  name: string
  email: string
  messenger: string
  visit_type: string
}

/** Same optional fields and validation in the live form and in the issuance transaction. */
export function checkContactFields(fields: CampaignFormFieldView[], input: Partial<ContactFields>) {
  const errors: Record<string, string> = {}
  const values: ContactFields = { name: '', email: '', messenger: '', visit_type: '' }
  for (const field of fields) {
    const key = field.key
    if (!field.enabled || key === 'phone') continue
    const value = input[key]?.trim() ?? ''
    values[key] = value
    if (!field.required && !value) continue
    if (key === 'name' && !value) errors.name = 'Укажите ваше имя'
    if (key === 'messenger' && !value) errors.messenger = 'Укажите контакт в Telegram или MAX'
    if (key === 'email') {
      if (!value) errors.email = 'Укажите адрес почты'
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors.email = 'Проверьте адрес почты'
    }
    if (key === 'visit_type' && !field.options?.includes(value))
      errors.visit_type = 'Выберите тип визита'
  }
  return { errors, values }
}
