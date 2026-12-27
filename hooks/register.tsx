import { atom, read, update } from 'claude-code'
import type { ContextCategory, EngineInterface, Register } from 'claude-code'

import type { Activity, AgentRow, Lang, Part, Snapshot, Tally } from '../types'
import {
  addSkill,
  addStep,
  countdown,
  dollars,
  EMPTY,
  fingerprint,
  historyScan,
  hitRate,
  levelColor,
  limitRow,
  minutesBetween,
  pastOfMessages,
  speed,
  toolName,
  typedSkill,
  withPast,
} from './core'
import type { Past } from './core'
import { duration, pickLang, TEXTS, tokens as formatTokens } from './texts'

const PANE = 'context-limits-panel'
const REFRESH_MS = 3000
const BRANCH_MS = 15_000
const COMPACT_AT = 80
const MAX_SKILLS = 12
const MAX_AGENTS = 10
const READ_BYTES = 2 * 1024 * 1024
const SUMMARY_START = 'This session is being continued from a previous conversation'

const tally = atom({ plugin: 'context-limits-panel', key: 'tally' } as const, EMPTY, {
  shape: 'tally-1',
})
const snapshot = atom({ plugin: 'context-limits-panel', key: 'snapshot' } as const, null, {
  shape: 'snapshot-4',
})
const parts = atom({ plugin: 'context-limits-panel', key: 'parts' } as const, [], {
  shape: 'parts-2',
})
const isOpen = atom({ plugin: 'context-limits-panel', key: 'isOpen' } as const, false)
const notice = atom({ plugin: 'context-limits-panel', key: 'notice' } as const, '', {
  shape: 'notice-1',
})
const lang = atom({ plugin: 'context-limits-panel', key: 'lang' } as const, 'en')
const cacheLeft = atom({ plugin: 'context-limits-panel', key: 'cacheLeft' } as const, 0)

const ACTIVE = ['pending', 'running', 'waiting', 'idle']
const PART_COLORS: Record<string, string> = {
  messages: '#4b8f9c',
  system_tools: '#9b8fd9',
  mcp_tools: '#c07fc4',
  mcp_instructions: '#a05f8f',
  system_prompt: '#8a8a8a',
  custom_agents: '#3b7be0',
  memory_files: '#d9734b',
  skills: '#d0a030',
}

// The tools running right now: call id -> name and whose it is.
const running = new Map<string, { name: string; agentId: string | undefined }>()
// Workflow agents are not in $.agent.list(), so the panel follows their turns itself.
type Loop = { model: string; startedAt: number; tokens: number; output: number }
const loops = new Map<string, Loop>()
const titles = new Map<string, string>()
let isAnswering = false
let waitingFor: string | undefined
let started = 0
let written = 0
let branch = ''
let branchReadAt = -Infinity

const readBranch = async ($: EngineInterface, now: number): Promise<string> => {
  // The branch rarely changes: no need to ask git every three seconds.
  if (now - branchReadAt < BRANCH_MS) return branch
  branchReadAt = now
  const copy = await $.vcs
    .detect({ path: await $.session.cwd() })
    .catch(() => null)
  branch = copy?.branch ?? ''
  return branch
}

const doing = (agentId?: string): string =>
  [
    ...new Set(
      [...running.values()].filter(one => one.agentId === agentId).map(one => one.name),
    ),
  ].join(', ')

const watchLoop = async ($: EngineInterface, id: string): Promise<void> => {
  if (loops.has(id)) return
  const startedAt = await $.clock.now().catch(() => 0)
  if (!loops.has(id)) loops.set(id, { model: '', startedAt, tokens: 0, output: 0 })
}

const activityNow = (areAgentsBusy: boolean): Activity => {
  if (waitingFor === 'permission prompt') return 'permission'
  if (waitingFor !== undefined) return 'answer'
  if (doing() !== '') return 'tool'
  if (isAnswering) return 'thinking'
  return areAgentsBusy ? 'agents' : 'you'
}

const collect = async ($: EngineInterface): Promise<Snapshot> => {
  const [usage, agents, model, turns, now] = await Promise.all([
    $.session.usage(),
    $.agent.list(),
    $.session.model(),
    $.session.turns(),
    $.clock.now(),
  ])
  const branchNow = await readBranch($, now)
  const active = agents.filter(one => ACTIVE.includes(one.status))
  const failed = agents.filter(one => one.status === 'failed' || one.status === 'killed')
  const listed = new Set(agents.map(one => one.id))
  const rows: AgentRow[] = [
    ...active.map(one => ({
      id: one.id,
      title: one.description,
      model: one.model ?? '',
      status: one.status,
      doing: doing(one.id),
      minutes: minutesBetween(one.startTime, now),
      tokens: one.tokenCount,
    })),
    ...[...loops]
      .filter(([id]) => !listed.has(id))
      .map(([id, one]) => ({
        id,
        title: titles.get(id) ?? '',
        model: one.model,
        status: 'running',
        doing: doing(id),
        minutes: minutesBetween(one.startedAt, now),
        tokens: one.tokens,
      })),
  ]

  return {
    model,
    activity: activityNow(rows.some(one => one.status !== 'idle')),
    doing: doing(),
    branch: branchNow,
    minutes: minutesBetween(usage.startedAt, now),
    turns,
    usd: usage.cost === undefined ? null : Math.round(usage.cost.usd * 100) / 100,
    context: {
      tokens: usage.context.tokens ?? null,
      window: usage.context.window,
      percent: usage.context.percent ?? null,
    },
    limits: usage.rateLimits.map(one => {
      const at = one.resetsAt === undefined ? null : Date.parse(one.resetsAt)
      const left = at === null ? null : at <= now ? -1 : minutesBetween(now, at)
      return limitRow(one.kind, one.percentUsed, left)
    }),
    agents: rows,
    finished: agents.length - active.length - failed.length,
    failed: failed.length,
    cacheExpiresAt: usage.promptCache?.expiresAt ?? null,
  }
}

// A write redraws the panel, so nothing is written without a change.
const refresh = async ($: EngineInterface): Promise<void> => {
  const mine = ++started
  try {
    const fresh = await collect($)
    const shown = await read($, snapshot)
    // Refreshes overlap: one that started earlier must not overwrite a fresher one.
    if (mine < written) return
    written = mine
    if (JSON.stringify(fresh) !== JSON.stringify(shown)) {
      await update($, snapshot, () => fresh)
      // The context shrank: the conversation may have been compacted.
      const before = shown?.context.tokens ?? null
      const after = fresh.context.tokens
      if (before !== null && (after === null || after < before)) {
        void countCompactions($)
      }
    }
  } catch {
    // The panel only shows things: its failure must not disturb the session.
  }
}

// The cache timer runs apart: nothing else is needed every second.
const tick = async ($: EngineInterface): Promise<void> => {
  try {
    const at = (await read($, snapshot))?.cacheExpiresAt ?? null
    const left =
      at === null ? 0 : Math.max(0, Math.round((at - (await $.clock.now())) / 1000))
    if (left !== (await read($, cacheLeft))) await update($, cacheLeft, () => left)
  } catch {
    // See refresh.
  }
}

const toPart = (row: ContextCategory): Part => ({
  id: row.id ?? row.name,
  name: row.name,
  tokens: row.tokens,
  color: PART_COLORS[row.id ?? ''] ?? '#8a8a8a',
})

// The breakdown is counted only while it is unfolded. `summary` sends no API requests.
const refreshParts = async ($: EngineInterface): Promise<void> => {
  try {
    if (!(await read($, isOpen))) return
    const { context } = await $.session.usage({ breakdown: 'summary' })
    const fresh = (context.breakdown?.categories ?? [])
      .filter(row => row.kind === 'used' && row.tokens > 0)
      .map(toPart)
      .sort((a, b) => b.tokens - a.tokens)
    await update($, parts, () => fresh)
  } catch {
    // See refresh.
  }
}

const count = ($: EngineInterface, change: (value: Tally) => Tally): void => {
  void update($, tally, change, { lasts: 'transcript' }).catch(() => undefined)
}

// Claude Code keeps session.compact from user plugins. But after a compaction
// the conversation starts with a summary, so a new summary is a new compaction.
const countCompactions = async ($: EngineInterface): Promise<void> => {
  try {
    const rows = await $.session.messages()
    if ('deny' in rows) return
    const summaries = rows.filter(
      row => row.role === 'user' && row.text.startsWith(SUMMARY_START),
    )
    const newest = summaries.at(-1)
    if (newest === undefined) return
    const mark = fingerprint(newest.text)
    count($, now =>
      now.lastSummary === mark
        ? now
        : {
            ...now,
            lastSummary: mark,
            compactions:
              now.lastSummary === ''
                ? Math.max(now.compactions, summaries.length)
                : now.compactions + 1,
          },
    )
  } catch {
    // See refresh.
  }
}

// The chat's past, from its transcript file: after a compaction
// $.session.messages() gives only what is left.
const readHistory = async ($: EngineInterface): Promise<Past> => {
  const scan = historyScan()
  try {
    const { transcriptPath } = await $.session.info()
    const { size } = await $.fs.stat(transcriptPath)
    let rest = ''
    for (let offset = 0; offset < size; offset += READ_BYTES) {
      const text = await $.fs.read(transcriptPath, { offset, length: READ_BYTES })
      const lines = (rest + text).split('\n')
      rest = lines.pop() ?? ''
      lines.forEach(scan.line)
    }
    scan.line(rest)
  } catch {
    // A new chat has no file yet.
  }
  return scan.result()
}

// Once per chat: counts what came before the panel or what an earlier version missed.
const seed = async ($: EngineInterface): Promise<void> => {
  if ((await read($, tally)).hasHistory) return
  const rows = await $.session.messages()
  if ('deny' in rows) return
  const past = await readHistory($)
  count($, now => ({
    ...withPast(withPast(now, past), pastOfMessages(rows)),
    hasHistory: true,
    isWhole: now.isWhole && (now.calls > 0 || (rows.length === 0 && past.tools === 0)),
  }))
}

const countSkill = ($: EngineInterface, name: string): void =>
  count($, now => ({ ...now, skills: addSkill(now.skills, name) }))

const compact = async ($: EngineInterface): Promise<void> => {
  await update($, notice, () => 'compacting')
  try {
    // $.session.compact is closed in VS Code, so this runs the ordinary /compact.
    // If Claude is still answering, it waits for the end of the answer.
    await $.command.run({ command: 'compact' })
    await countCompactions($)
    await update($, notice, () => '')
  } catch {
    await update($, notice, () => 'compactFailed')
  }
  await refresh($)
  await refreshParts($)
}

const chooseLang = async ($: EngineInterface, option: unknown): Promise<Lang> => {
  const setting = await $.settings.read({ key: 'language' }).catch(() => undefined)
  const locale = new Intl.DateTimeFormat().resolvedOptions().locale
  const chosen = pickLang(option, setting, locale)
  if (chosen !== (await read($, lang))) await update($, lang, () => chosen)
  return chosen
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    const t = TEXTS[await chooseLang($, options.language)]
    await $.command.register({
      name: 'panel',
      description: t.command,
    })
    void $.ui.open({ id: PANE, title: t.title }).catch(() => undefined)
    // Awaited: otherwise the first turn would land in both the past and the counters.
    await seed($).catch(() => undefined)
    void countCompactions($)
    void refresh($)
    $.clock.every(REFRESH_MS, () => void refresh($))
    $.clock.every(1000, () => void tick($))

    return next(e)
  })

  // /clear and /resume swap the chat in place, with no session.start.
  on('session.load', async ($, e, next) => {
    const result = await next(e)
    isAnswering = false
    await seed($).catch(() => undefined)
    void countCompactions($)
    void refresh($)
    void refreshParts($)

    return result
  }).catch(($, e, next) => next(e))

  on('session.state', async ($, e, next) => {
    waitingFor = e.status === 'waiting' ? (e.waitingFor ?? 'input needed') : undefined
    void refresh($)

    return next(e)
  })

  // Only the agent's title is taken from here: turn.start does not carry it.
  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    if (result.deny === undefined && result.agentId !== undefined) {
      titles.set(result.agentId, e.description)
      void refresh($)
    }

    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'panel' }, async $ => {
    const t = TEXTS[await read($, lang)]
    await $.ui.open({ id: PANE, title: t.title })
    await refresh($)

    return { text: t.opened }
  })

  on('session.measure', async ($, e, next) => {
    const result = await next(e)
    void refresh($)
    void refreshParts($)

    return result
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      isAnswering = true
      const skill = typedSkill(e.text)
      if (skill !== null) countSkill($, skill)
      void update($, notice, () => '').catch(() => undefined)
    } else {
      await watchLoop($, e.agentId)
    }
    void refresh($)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      isAnswering = false
    } else {
      loops.delete(e.agentId)
    }
    void refresh($)

    return next(e)
  })

  // The model's answer passes through unchanged, the panel only counts tokens.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      const effort = String(e.effort ?? '')
      count($, now => (now.effort === effort ? now : { ...now, effort }))
    } else {
      // After the mod reloads, the turn's start is already past, so check here too.
      await watchLoop($, e.agentId)
    }
    let firstAt: Promise<number> | undefined
    const stream = next(e)
    for await (const chunk of stream) {
      if (chunk.kind !== 'engine') firstAt ??= $.clock.now().catch(() => 0)
      yield chunk
    }
    const result = await stream.result
    const { usage } = result
    if (usage !== null) {
      const from = (await firstAt) ?? 0
      const to = await $.clock.now().catch(() => 0)
      count($, now => addStep(now, usage, from > 0 ? to - from : 0))
      void refreshParts($)
      const own = e.agentId === undefined ? undefined : loops.get(e.agentId)
      if (own !== undefined) {
        // As the engine's tokenCount: the last request's input and all the output.
        own.model = usage.model
        own.output += usage.output_tokens
        own.tokens =
          usage.input_tokens +
          usage.cache_read_input_tokens +
          usage.cache_creation_input_tokens +
          own.output
      }
    }

    return result
  })

  on('tool.call', async ($, e, next) => {
    running.set(e.tool_use_id, { name: toolName(e.tool), agentId: e.agentId })
    count($, now => ({ ...now, tools: now.tools + 1 }))
    void refresh($)
    try {
      const result = await next(e)
      // Claude Code keeps skill.prompt from user plugins, so skills are caught here,
      // and those typed with `/` in turn.start.
      if (e.tool === 'Skill' && !('deny' in result) && !result.isError) {
        countSkill($, e.skill)
      }

      return result
    } finally {
      running.delete(e.tool_use_id)
      void refresh($)
    }
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const t = TEXTS[await read($, lang)]
    const tokens = (n: number) => formatTokens(n, t)
    const time = (minutes: number) => duration(minutes, t)
    const now = await read($, snapshot)
    const sum = await read($, tally)
    const left = await read($, cacheLeft)
    const isShown = await read($, isOpen)
    const rows = await read($, parts)
    const message = await read($, notice)

    if (now === null) return <Text dimColor>{t.collecting}</Text>

    const { percent, window } = now.context
    const used = now.context.tokens
    const activity = now.activity === 'tool' ? now.doing : t.activity[now.activity]

    // A narrow window: the panel sits above the prompt, with room for one line.
    if (e.props.placement === 'inline' || e.props.placement === 'widget') {
      return (
        <Box flexWrap="wrap" columnGap="md">
          <Text color={levelColor(percent ?? 0)}>
            {t.context} {percent === null ? '—' : `${percent}%`}
          </Text>
          {now.limits.map(limit => (
            <Text color={levelColor(limit.percent)}>
              {t.limits[limit.kind] ?? limit.kind}{' '}
              {limit.isReset ? t.isReset : `${limit.percent}%`}
            </Text>
          ))}
          {now.agents.length > 0 && <Text>{`${t.agents}: ${now.agents.length}`}</Text>}
          <Text dimColor>{activity}</Text>
        </Box>
      )
    }

    const line = (
      <Box width="100%" height={0.06} backgroundColor="promptBorder" />
    )
    const piece = (width: number, color: string) =>
      width > 0 && <Box width={`${width}%`} height={0.3} backgroundColor={color} />
    // The bar is made of pieces: VS Code cannot lay a mark over a filled one.
    const level = (value: number, mark: number | null) => {
      const fill = Math.min(100, Math.max(0, Math.round(value)))
      const color = levelColor(value)
      if (mark === null) {
        return (
          <Box width="100%" flexWrap="nowrap">
            {piece(fill, color)}
            {piece(100 - fill, 'promptBorder')}
          </Box>
        )
      }
      return (
        <Box width="100%" flexWrap="nowrap" alignItems="center">
          {piece(Math.min(fill, mark), color)}
          {piece(mark - Math.min(fill, mark), 'promptBorder')}
          <Box width={0.3} height={0.7} flexShrink={0} backgroundColor="text" />
          {piece(fill - Math.min(fill, mark), color)}
          {piece(100 - Math.max(fill, mark), 'promptBorder')}
        </Box>
      )
    }
    const row = (name: string, value: string) => (
      <Box justifyContent="space-between" gap="sm" flexWrap="nowrap">
        <Box flexShrink={0}>
          <Text dimColor>{name}</Text>
        </Box>
        <Text wrap="truncate-end" tabular>
          {value}
        </Text>
      </Box>
    )
    const total = rows.reduce((n, part) => n + part.tokens, 0)
    const hits = hitRate(sum)
    const rate = speed(sum)

    return (
      <Box flexDirection="column" gap={0.6}>
        <Box justifyContent="space-between" gap="sm" flexWrap="nowrap">
          <Box flexShrink={0}>
            <Text weight="semibold">{now.model}</Text>
            {sum.effort !== '' && <Text dimColor> · {sum.effort}</Text>}
          </Box>
          <Text dimColor wrap="truncate-end">
            {activity}
          </Text>
        </Box>
        {line}

        <Box flexDirection="column" gap={0.25}>
          <Box justifyContent="space-between">
            <Text weight="semibold">{t.context}</Text>
            <Text weight="semibold" size="heading" tabular color={levelColor(percent ?? 0)}>
              {percent === null ? '—' : `${percent}%`}
            </Text>
          </Box>
          {level(percent ?? 0, null)}
          {used === null ? (
            <Text dimColor size="footnote">
              {t.noContext(tokens(window))}
            </Text>
          ) : (
            <Box justifyContent="space-between" columnGap="sm">
              <Text dimColor size="footnote">
                {t.usedOf(tokens(used), tokens(window))}
              </Text>
              <Text dimColor size="footnote">
                {t.free(tokens(Math.max(0, window - used)))}
              </Text>
            </Box>
          )}
          {(percent ?? 0) < COMPACT_AT ? (
            row(t.compactions, String(sum.compactions))
          ) : (
            <Box justifyContent="space-between" alignItems="center" gap="sm">
              <Text color="error">{t.almostFull(sum.compactions)}</Text>
              <Button key="compact" label={t.compact} onPress={() => void compact($)} />
            </Box>
          )}
          {message !== '' && <Text dimColor>{t[message]}</Text>}
          <Button
            key="parts"
            plain
            dimColor
            label={`${isShown ? '▾' : '▸'} ${t.breakdown}`}
            onPress={async () => {
              await update($, isOpen, value => !value)
              await refreshParts($)
            }}
          />
          {isShown && rows.length === 0 && <Text dimColor>{t.counting}</Text>}
          {isShown && rows.length > 0 && (
            <Box flexDirection="column" gap={0.15}>
              <Box width="100%" flexWrap="nowrap">
                {rows.map(part =>
                  // The engine takes whole percents only; a tiny part keeps one.
                  piece(Math.max(1, Math.round((part.tokens / total) * 100)), part.color),
                )}
              </Box>
              {rows.map(part => (
                <Box justifyContent="space-between" gap="sm" flexWrap="nowrap">
                  <Text wrap="truncate-end">
                    <Text color={part.color}>● </Text>
                    {t.parts[part.id] ?? part.name}
                  </Text>
                  <Box flexShrink={0}>
                    <Text tabular>{tokens(part.tokens)}</Text>
                  </Box>
                </Box>
              ))}
              <Text dimColor size="footnote">
                {t.roughEstimate}
              </Text>
            </Box>
          )}
        </Box>
        {line}

        {now.limits.length > 0 && (
          <Box flexDirection="column" gap={0.6}>
            {now.limits.map(limit => (
              <Box flexDirection="column" gap={0.15}>
                <Box justifyContent="space-between">
                  <Text>{t.limits[limit.kind] ?? limit.kind}</Text>
                  <Text tabular>{limit.isReset ? t.isReset : `${limit.percent}%`}</Text>
                </Box>
                {level(limit.percent, limit.elapsed)}
                {limit.minutesLeft !== null && (
                  <Text dimColor size="footnote">
                    {t.resetsIn(time(limit.minutesLeft))}
                  </Text>
                )}
                {limit.isReset && (
                  <Text dimColor size="footnote">
                    {t.resetNote}
                  </Text>
                )}
                {(limit.isSpent || limit.lasts !== null) && (
                  <Text color="error" size="footnote">
                    {limit.lasts === null ? t.limitSpent : t.lastsFor(time(limit.lasts))}
                  </Text>
                )}
              </Box>
            ))}
          </Box>
        )}
        {now.limits.length > 0 && line}

        <Box flexDirection="column" gap={0.15}>
          <Text weight="semibold">{`${t.agents}: ${now.agents.length}`}</Text>
          {now.agents.length === 0 && <Text dimColor>{t.noAgents}</Text>}
          {now.agents.slice(0, MAX_AGENTS).map(agent => (
            <Box flexDirection="column">
              <Text wrap="truncate-end">{agent.title || t.agent}</Text>
              <Text dimColor size="footnote">
                {[
                  agent.model.replace('claude-', ''),
                  agent.doing !== '' ? agent.doing : (t.status[agent.status] ?? agent.status),
                  time(agent.minutes),
                  t.tokens(tokens(agent.tokens)),
                ]
                  .filter(part => part !== '')
                  .join(' · ')}
              </Text>
            </Box>
          ))}
          {now.agents.length > MAX_AGENTS && (
            <Text dimColor size="footnote">
              {t.more(now.agents.length - MAX_AGENTS)}
            </Text>
          )}
          {now.finished > 0 && (
            <Text dimColor size="footnote">
              {`${t.finished}: ${now.finished}`}
            </Text>
          )}
          {now.failed > 0 && (
            <Text color="error" size="footnote">
              {`${t.failed}: ${now.failed}`}
            </Text>
          )}
        </Box>
        <Box flexDirection="column" gap={0.15}>
          <Text weight="semibold">{`${t.skills}: ${sum.skills.length}`}</Text>
          <Text dimColor={sum.skills.length === 0}>
            {sum.skills.length === 0
              ? t.noSkills
              : sum.skills
                  .slice(0, MAX_SKILLS)
                  .map(one => one.name + (one.count > 1 ? ` ×${one.count}` : ''))
                  .join(', ') +
                (sum.skills.length > MAX_SKILLS
                  ? ` ${t.more(sum.skills.length - MAX_SKILLS)}`
                  : '')}
          </Text>
        </Box>
        {line}

        <Box flexDirection="column" gap={0.15}>
          {row(t.apiEstimate, now.usd === null ? '—' : dollars(now.usd))}
          {row(
            t.cacheSaved,
            sum.calls === 0 || sum.hasUnknownPrice
              ? '—'
              : dollars(sum.saved),
          )}
          {row(
            t.cacheWarm,
            left > 0 ? countdown(left) : now.cacheExpiresAt === null ? '—' : t.cacheCold,
          )}
        </Box>
        {line}

        <Box flexDirection="column" gap={0.15}>
          <Text weight="semibold">{t.details}</Text>
          {row(t.elapsed, time(now.minutes))}
          {now.branch !== '' && row(t.branch, now.branch)}
          {row(t.prompts, String(now.turns))}
          {row(t.apiCalls, String(sum.calls))}
          {row(t.tools, String(sum.tools))}
          {row(t.uncachedAndOutput, `${tokens(sum.input)} / ${tokens(sum.output)}`)}
          {row(t.cacheHits, hits === null ? '—' : `${hits}%`)}
          {row(t.speed, rate === null ? '—' : t.perSecond(rate))}
          {!sum.isWhole && (
            <Text dimColor size="footnote">
              {t.sincePanel}
            </Text>
          )}
        </Box>
      </Box>
    )
  })
}
