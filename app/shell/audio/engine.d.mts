export type Preview = { duration: number; path: string }
export function createPlayer(): {
  preview(src: string): Promise<Preview>
  clock(time: number, duration?: number): string
  toggle(src: string): void
  play(src: string, time?: number): Promise<void>
  pause(): void
  loop(value: boolean): void
  reset(): void
  dispose(): void
  get(): { src: string; playing: boolean; time: number; loop: boolean; error: boolean }
  subscribe(fn: () => void): () => void
}
