export type LimitBandFill = { tokens: number; window: number }

export type LimitBandWindow = { kind: string; percent: number; resetsAt?: string }

declare module 'claude-code' {
  interface PluginState {
    'limit-band': {
      fill: LimitBandFill | null
      reported: boolean
      windows: LimitBandWindow[]
      now: number
    }
  }
}
