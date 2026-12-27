export type Lang = 'en' | 'ru' | 'zh'

/** What the main conversation is doing. */
export type Activity = 'permission' | 'answer' | 'tool' | 'thinking' | 'agents' | 'you'

export type Notice = '' | 'compacting' | 'compactFailed'

export type SkillUse = { name: string; count: number }

/** The counters the panel keeps itself. They are stored with the chat. */
export type Tally = {
  /** false: the chat is older than the panel, requests before it are not counted. */
  isWhole: boolean
  calls: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** Dollars the cache saved compared with plain input. */
  saved: number
  /** A model missing from the price table answered: the savings are unknown. */
  hasUnknownPrice: boolean
  /** For the speed: how many tokens were written, and in what time. */
  timedTokens: number
  timedMs: number
  tools: number
  skills: SkillUse[]
  /** Tools, skills and compactions before the panel are already read from the transcript. */
  hasHistory?: boolean
  /** How many times the conversation was compacted. */
  compactions: number
  /** The last compaction summary's fingerprint, so that it is not counted twice. */
  lastSummary: string
  /** The last request's effort; '' when there was none or the model takes none. */
  effort: string
}

export type LimitRow = {
  kind: string
  percent: number
  minutesLeft: number | null
  /** The share of the window that has passed, %; null when its length is unknown. */
  elapsed: number | null
  isSpent: boolean
  /** At this pace the rest lasts this many minutes; null when it lasts to the reset. */
  lasts: number | null
  /** The window has reset with no new figures yet: the old percentage is wrong. */
  isReset: boolean
}

export type AgentRow = {
  id: string
  title: string
  model: string
  status: string
  /** The tool the agent is running now; '' for none. */
  doing: string
  minutes: number
  tokens: number
}

export type Part = { id: string; name: string; tokens: number; color: string }

export type Snapshot = {
  model: string
  activity: Activity
  /** The tools the main conversation is running, when `activity` is `tool`. */
  doing: string
  branch: string
  minutes: number
  turns: number
  usd: number | null
  context: { tokens: number | null; window: number; percent: number | null }
  limits: LimitRow[]
  agents: AgentRow[]
  finished: number
  failed: number
  cacheExpiresAt: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'context-limits-panel': {
      tally: Shaped<Tally>
      snapshot: Shaped<Snapshot | null>
      parts: Shaped<Part[]>
      isOpen: boolean
      notice: Shaped<Notice>
      lang: Lang
      cacheLeft: number
    }
  }
}
