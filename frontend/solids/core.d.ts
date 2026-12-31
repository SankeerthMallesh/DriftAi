export interface Kit { rgb(color: string): number[] }
export function core(gl: WebGL2RenderingContext): Kit | null
