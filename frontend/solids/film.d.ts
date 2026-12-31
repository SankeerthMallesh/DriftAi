export type Rgb = readonly number[]
export interface Shot { model: string; ink: Rgb[]; back: Rgb }
export function film(gl: WebGL2RenderingContext, kit: unknown, shots: Shot[], end: Rgb): { draw(p: number, w: number, h: number): void; stops: number } | null
export function play(root: HTMLElement, pin: HTMLElement, caps: HTMLElement[], stops: number, show: (p: number, w: number, h: number) => void): () => void
