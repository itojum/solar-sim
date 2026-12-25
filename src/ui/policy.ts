import type { Policy } from '../worker/types'

// Only migrate old automatic pauses once. New opt-in pauses persist.
export function initialPolicy(): Policy {
  try {
    const current = localStorage.getItem('solarPolicyV2')
    if (current) return JSON.parse(current) ?? {}
    const legacy = JSON.parse(localStorage.getItem('solarPolicy') ?? '{}')
    return Object.fromEntries(
      Object.entries(legacy).filter(([, value]) => value === 'slow'),
    )
  } catch {
    return {}
  }
}
