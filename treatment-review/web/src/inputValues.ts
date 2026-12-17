import { pretty } from './shared'

// The model owns group membership. These labels only add units to the supplied values.
export function weight(value: number) {
  if (!value) return '0'
  return value < 0.001 ? value.toExponential(2) : String(Number(value.toFixed(3)))
}

export function inputValue(field: string, value: string | number) {
  if (typeof value === 'string') {
    if (field === 'PATIENT_GENDER')
      return value === 'F' ? 'Female (F)' : value === 'M' ? 'Male (M)' : value
    return pretty(value)
  }
  const count = (unit: string) => value + ' ' + unit + (value === 1 ? '' : 's')
  switch (field) {
    case 'PATIENT_AGE':
      return count('year')
    case 'NUM_CONDITIONS':
      return count('condition')
    case 'SYMPTOMS_5':
      return count('symptom') + ' in 5 days'
    case 'SYM_DECAY_3D':
      return weight(value) + (value === 1 ? ' weighted day' : ' weighted days')
    case 'CARE_DAYS_365':
      return count('day') + ' in prior year'
    case 'MED_LEVELS_365':
      return count('warning level') + ' in prior year'
    default:
      return String(value)
  }
}
