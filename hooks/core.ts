// The arithmetic: nothing here talks to Claude Code or holds a word the panel shows.
import type { LimitRow, SkillUse, Tally } from '../types'

export const EMPTY: Tally = {
  isWhole: true,
  calls: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  saved: 0,
  hasUnknownPrice: false,
  timedTokens: 0,
  timedMs: 0,
  tools: 0,
  skills: [],
  compactions: 0,
  lastSummary: '',
  effort: '',
}

// $ per million tokens: [input, cache read, 5-minute cache write].
// A one-hour write costs twice the input. Longer keys go before shorter ones.
const PRICES: [string, [number, number, number]][] = [
  ['claude-fable-5-2', [8, 0.2, 10]],
  ['claude-mythos-5-2', [8, 0.2, 10]],
  ['claude-fable-5-1', [10, 0.25, 12.5]],
  ['claude-mythos-5-1', [10, 0.25, 12.5]],
  ['claude-fable-5', [10, 1, 12.5]],
  ['claude-mythos-5', [10, 1, 12.5]],
  ['claude-opus-5-6', [4, 0.2, 5]],
  ['claude-opus-5-5', [4, 0.2, 5]],
  ['claude-sonnet-5-6', [2, 0.1, 2.5]],
  ['claude-sonnet-5-5', [2, 0.1, 2.5]],
  ['claude-opus-5', [5, 0.5, 6.25]],
  ['claude-sonnet-5', [2, 0.2, 2.5]],
  ['claude-opus-4', [5, 0.5, 6.25]],
  ['claude-sonnet-4', [3, 0.3, 3.75]],
  ['claude-haiku-4-5', [1, 0.1, 1.25]],
  ['claude-haiku-5-5', [0.1, 0.01, 0.125]],
]

// Haiku 5.5 costs more once the prompt is over 100,000 tokens.
const LONG_AT = 100_000
const LONG: Record<string, [number, number, number]> = {
  'claude-haiku-5-5': [0.5, 0.05, 0.625],
}

export type StepUsage = {
  model: string
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  ephemeral_1h_input_tokens?: number
}

/** What the cache saved on one response, $; null when the model's price is unknown. */
export const cacheSaving = (usage: StepUsage): number | null => {
  const name = usage.model.toLowerCase().replace(/\./g, '-')
  const found = PRICES.find(([key]) => name.includes(key))
  if (found === undefined) return null
  const prompt =
    usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
  const [input, read, write] = (prompt > LONG_AT ? LONG[found[0]] : undefined) ?? found[1]
  const hour = usage.ephemeral_1h_input_tokens ?? 0
  const short = usage.cache_creation_input_tokens - hour
  return (
    (usage.cache_read_input_tokens * (input - read) -
      short * (write - input) -
      hour * input) /
    1_000_000
  )
}

/** Adds one model response to the counters; ms is how long it was being written. */
export const addStep = (tally: Tally, usage: StepUsage, ms: number): Tally => {
  const saving = cacheSaving(usage)
  // A response under half a second comes in one piece: no speed can be read from it.
  const isTimed = ms >= 500
  return {
    ...tally,
    calls: tally.calls + 1,
    input: tally.input + usage.input_tokens,
    output: tally.output + usage.output_tokens,
    cacheRead: tally.cacheRead + usage.cache_read_input_tokens,
    cacheWrite: tally.cacheWrite + usage.cache_creation_input_tokens,
    saved: tally.saved + (saving ?? 0),
    hasUnknownPrice: tally.hasUnknownPrice || saving === null,
    timedTokens: tally.timedTokens + (isTimed ? usage.output_tokens : 0),
    timedMs: tally.timedMs + (isTimed ? ms : 0),
  }
}

export const addSkill = (list: SkillUse[], name: string): SkillUse[] => {
  const count = list.find(one => one.name === name)?.count ?? 0
  // The skill used last stands first.
  return [{ name, count: count + 1 }, ...list.filter(one => one.name !== name)]
}

/** What the chat held before the panel. */
export type Past = { tools: number; skills: SkillUse[]; compactions: number }

/** Fills the counters in from the past. Calling it again doubles nothing. */
export const withPast = (tally: Tally, past: Past): Tally => {
  const before = (name: string) => past.skills.find(one => one.name === name)?.count ?? 0
  return {
    ...tally,
    tools: Math.max(tally.tools, past.tools),
    compactions: Math.max(tally.compactions, past.compactions),
    skills: [
      ...tally.skills.map(one => ({
        name: one.name,
        count: Math.max(one.count, before(one.name)),
      })),
      ...past.skills.filter(one => !tally.skills.some(mine => mine.name === one.name)),
    ],
  }
}

type MessageRow = {
  role: string
  text: string
  toolUses: readonly { tool: string; input: unknown; isError?: boolean }[]
}

/** The same from the chat's messages, for when there is no transcript file yet (a fork). */
export const pastOfMessages = (rows: readonly MessageRow[]): Past => ({
  tools: rows.reduce((n, row) => n + row.toolUses.length, 0),
  compactions: 0,
  skills: rows
    .flatMap(row => {
      if (row.role === 'user') return typedSkill(row.text) ?? []
      return row.toolUses
        .filter(use => use.tool === 'Skill' && !use.isError)
        .map(use => (use.input as { skill?: unknown }).skill)
        .filter((name): name is string => typeof name === 'string')
    })
    .reduce<SkillUse[]>(addSkill, []),
})

type Block = {
  type?: string
  id?: string
  name?: string
  text?: string
  input?: { skill?: unknown }
  tool_use_id?: string
  is_error?: boolean
}
type FileRow = {
  type?: string
  subtype?: string
  isSidechain?: boolean
  message?: { content?: string | Block[] }
}

const USEFUL = [
  '"type":"tool_use"',
  '"is_error":true',
  '"compact_boundary"',
  '<command-message>',
]

/** Counts the past from the transcript file's lines, which also hold what was compacted away. */
export const historyScan = () => {
  const tools = new Set<string>()
  const failed = new Set<string>()
  const skills: { name: string; id: string }[] = []
  let compactions = 0

  const line = (text: string): void => {
    // The file can be tens of megabytes: parse only the lines that matter.
    if (!USEFUL.some(mark => text.includes(mark))) return
    let row: FileRow
    try {
      row = JSON.parse(text) as FileRow
    } catch {
      return
    }
    if (row.isSidechain) return
    if (row.subtype === 'compact_boundary') compactions += 1
    const content = row.message?.content ?? []
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content
    if (row.type === 'user') {
      const name = typedSkill(blocks.map((block: Block) => block.text ?? '').join(''))
      if (name !== null) skills.push({ name, id: '' })
      for (const block of blocks as Block[]) {
        if (block.is_error && block.tool_use_id !== undefined) failed.add(block.tool_use_id)
      }
    }
    if (row.type !== 'assistant') return
    for (const block of blocks as Block[]) {
      if (block.type !== 'tool_use' || block.id === undefined || tools.has(block.id)) continue
      tools.add(block.id)
      const name = block.input?.skill
      if (block.name === 'Skill' && typeof name === 'string') skills.push({ name, id: block.id })
    }
  }

  const result = (): Past => ({
    tools: tools.size,
    compactions,
    skills: skills
      .filter(one => !failed.has(one.id))
      .reduce<SkillUse[]>((list, one) => addSkill(list, one.name), []),
  })

  return { line, result }
}

/** The name of a skill typed with `/`. Plain commands put <command-name> first. */
export const typedSkill = (text: string): string | null =>
  /^<command-message>[^<]*<\/command-message>\s*<command-name>\/?([^<]+)<\/command-name>/.exec(
    text,
  )?.[1] ?? null

export const hitRate = (tally: Tally): number | null => {
  const prompt = tally.input + tally.cacheRead + tally.cacheWrite
  return prompt > 0 ? Math.round((tally.cacheRead / prompt) * 100) : null
}

export const speed = (tally: Tally): number | null =>
  tally.timedMs > 0 ? Math.round(tally.timedTokens / (tally.timedMs / 1000)) : null

const WINDOW_MINUTES: Record<string, number> = {
  five_hour: 5 * 60,
  seven_day: 7 * 24 * 60,
}

/** A limit with its pace; minutesLeft below zero means the reset time has passed. */
export const limitRow = (
  kind: string,
  percentUsed: number,
  minutesLeft: number | null,
): LimitRow => {
  const percent = Math.round(percentUsed)
  const length = WINDOW_MINUTES[kind]
  const isSpent = percentUsed >= 100
  const row = { kind, percent, minutesLeft, elapsed: null, isSpent, lasts: null, isReset: false }
  if (minutesLeft !== null && minutesLeft < 0) {
    return { ...row, percent: 0, minutesLeft: null, isSpent: false, isReset: true }
  }
  if (length === undefined || minutesLeft === null) return row
  const passed = Math.min(length, Math.max(0, length - minutesLeft))
  const elapsed = Math.round((passed / length) * 100)
  if (isSpent) return { ...row, elapsed }
  // Early in the window the pace is noise, and at low usage it bothers nobody.
  if (percentUsed < 30 || elapsed < 5 || percent <= elapsed) return { ...row, elapsed }
  const lasts = Math.floor((100 - percentUsed) / (percentUsed / passed))
  return { ...row, elapsed, lasts }
}

/** A dollar amount; one that rounds to zero carries no minus. */
export const dollars = (usd: number): string => {
  const cents = Math.round(usd * 100)
  return `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`
}

export const countdown = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export const minutesBetween = (from: number, to: number): number =>
  Math.max(0, Math.floor((to - from) / 60_000))

export const levelColor = (percent: number): string =>
  percent >= 85 ? 'error' : percent >= 65 ? 'warning' : 'success'

/** A short fingerprint of a text: compares two summaries without keeping them. */
export const fingerprint = (text: string): string => {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0
  return `${text.length}:${hash}`
}

/** mcp__github__create_issue -> create_issue */
export const toolName = (tool: string): string =>
  tool.startsWith('mcp__') ? (tool.split('__').at(-1) ?? tool) : tool
