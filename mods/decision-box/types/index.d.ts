export type DecisionBoxItem = {
  nr: string
  title: string
  short: string
  status: string
  signoff: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'decision-box': { items: DecisionBoxItem[] | null }
  }
}
