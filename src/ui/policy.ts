import type { Policy } from '../worker/types'

export function initialPolicy(): Policy {
  try {
    return JSON.parse(localStorage.getItem('solarPolicyV2') ?? '{}') ?? {}
  } catch {
    return {}
  }
}
