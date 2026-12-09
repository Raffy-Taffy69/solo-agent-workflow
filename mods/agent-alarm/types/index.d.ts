export type AgentAlarmSeen = Record<string, string>

declare module 'claude-code' {
  interface PluginState {
    'agent-alarm': {
      seen: AgentAlarmSeen | null
      stuckReported: Record<string, number>
    }
  }
}
