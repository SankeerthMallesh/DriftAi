import type { BotId } from '../../types.ts'

/** On-device fallbacks, NOT Kokoro. These are preferences, never a reason to fetch a voice.
 * The proposed Kokoro casting is documented separately until a real host is proven. */
export const DEVICE_VOICE_PROFILES: Record<BotId, { names: readonly string[]; rate: number; pitch: number }> = {
  finance_bot: { names: ['Daniel', 'Microsoft David'], rate: .96, pitch: .98 },
  analyst_bot: { names: ['Samantha', 'Microsoft Zira'], rate: .97, pitch: 1 },
  marketing_bot: { names: ['Karen', 'Microsoft Zira'], rate: 1.06, pitch: 1.04 },
  ops_bot: { names: ['Rishi', 'Microsoft David'], rate: 1, pitch: .96 },
  risk_bot: { names: ['Moira', 'Microsoft David'], rate: .91, pitch: .94 },
  supply_chain_bot: { names: ['Tessa', 'Microsoft David'], rate: .98, pitch: 1 },
  cx_bot: { names: ['Samantha', 'Microsoft Zira'], rate: .94, pitch: 1.04 },
  cfo_bot: { names: ['Daniel', 'Microsoft David'], rate: .93, pitch: .93 },
}

export function chooseDeviceVoice<T extends { localService: boolean; lang: string; name: string; default: boolean }>(voices: readonly T[], id: BotId): T | null {
  const eligible = voices.filter(v => v.localService === true && /^en(?:[-_]|$)/i.test(v.lang))
  for (const name of DEVICE_VOICE_PROFILES[id].names) {
    const voice = eligible.find(v => v.name === name)
    if (voice) return voice
  }
  return eligible.find(v => v.default) ?? eligible[0] ?? null
}
