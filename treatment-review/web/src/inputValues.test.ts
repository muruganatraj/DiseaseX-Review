import { expect, it } from 'vitest'
import { inputValue, weight } from './inputValues'
it('formats values using the units of the actual feature', () => {
  expect(inputValue('SYM_DECAY_3D', 0.629960524947)).toEqual('0.63 weighted days')
  expect(inputValue('SYMPTOMS_5', 1)).toEqual('1 symptom in 5 days')
  expect(inputValue('MED_LEVELS_365', 2)).toEqual('2 warning levels in prior year')
  expect(inputValue('NUM_CONDITIONS', 0)).toEqual('0 conditions')
  expect(inputValue('CARE_DAYS_365', 25)).toEqual('25 days in prior year')
  expect(inputValue('PHYSICIAN_TYPE', 'UNKNOWN')).toEqual('Unrecorded')
  expect(inputValue('PATIENT_GENDER', 'M')).toEqual('Male (M)')
  expect(weight(0.000000015)).toBe('1.50e-8')
  expect(weight(0)).toBe('0')
})
