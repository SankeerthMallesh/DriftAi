/** Ways to change every character at once. Names are always kept, and only Drift's own lists are used. */
import { EYES, EYEWEAR, HATS, NECKWEAR, SHAPES, TEXTURES } from './botArt.ts'
import type { AvatarSettings, TeamLooks } from './BotAvatar.tsx'
import type { BotId } from './types.ts'

const HUES = [null, 209, 242, 278, 332, 12, 44, 150]
const TRIMS = [undefined, 222, 345, 150, 24, 290]
const one = <T,>(list: readonly T[], random: () => number): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))]

export function randomLook(name?: string, random: () => number = Math.random): AvatarSettings {
  const trim = one(TRIMS, random)
  return {
    hue: one(HUES, random), accessory: 'none', shape: one(SHAPES, random), texture: one(TEXTURES, random), eyes: one(EYES, random),
    eyewear: one(EYEWEAR, random), hat: one(HATS, random), neck: one(NECKWEAR, random), ...(trim === undefined ? {} : { trim }), ...(name ? { name } : {}),
  }
}
export const shuffled = (ids: readonly BotId[], looks: TeamLooks, random?: () => number): TeamLooks => Object.fromEntries(ids.map(id => [id, randomLook(looks[id]?.name, random)]))
export const originals = (ids: readonly BotId[], looks: TeamLooks): TeamLooks => Object.fromEntries(ids.map(id => [id, { hue: null, accessory: 'none', ...(looks[id]?.name ? { name: looks[id]!.name } : {}) } as AvatarSettings]))
