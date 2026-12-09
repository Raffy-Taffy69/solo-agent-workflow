// Pipeline board 0.5.0: ticking clock of an agent card. Runs on the surface's clock (every
// second), so the board does not need to query again for it. `since` and `now` come from $.clock of
// the hooks module; between two redraws it keeps counting by itself. Reads and writes nothing.
import type { ClientModule } from 'claude-code'

type Props = { since: number; now: number; tone: string; width: number }
type Memo = { base: number; ticks: number; last: number }
type State = { memo: Memo }

const two = (n: number) => String(n).padStart(2, '0')
const text = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}:${two(s % 60)}` : `${Math.floor(m / 60)}h${two(m % 60)}`
}

const Clock: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements
  const memo = surface.state?.memo ?? { base: 0, ticks: 0, last: -1 }
  if (props.now !== memo.last) {
    // new measurement from the hooks module: keep counting from there
    memo.last = props.now
    memo.base = props.now - props.since
    memo.ticks = 0
  }
  if (surface.state === undefined) {
    surface.setState({ memo })
    surface.every(1000, () => {
      memo.ticks += 1
      surface.setState({ memo })
    })
  }
  return <Text color={props.tone}>{text(memo.base + memo.ticks * 1000).padStart(props.width)}</Text>
}

export default Clock
