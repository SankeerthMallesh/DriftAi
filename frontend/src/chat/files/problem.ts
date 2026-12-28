/** Why a file can't be read. `read.ts` turns this into words for the person. */
export class Unreadable extends Error {
  readonly why: 'password' | 'damaged' | 'big' | 'empty' | 'unknown'
  constructor(why: Unreadable['why']) { super(why); this.why = why }
}
