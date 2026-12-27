import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { addStep, cacheSaving, dollars, EMPTY, limitRow, speed } from '../hooks/core'
import { duration, pickLang, TEXTS, tokens } from '../hooks/texts'

// The language is pinned: `auto` would follow the machine the tests run on.
const EN = { options: { language: 'en' } }

const HOUR = 3_600_000
const NOW = 100 * HOUR

const pane = (placement: 'dock' | 'inline') =>
  ({
    plugin: 'context-limits-panel',
    component: 'Pane',
    requestId: 'context-limits-panel',
    surface: 'vscode',
    props: {
      title: 'Session',
      isFocused: false,
      bodyColumns: 40,
      placement,
      scroll: { offset: 0, bodyRows: 60 },
      view: {},
    },
  }) as const

const agent = (id: string, status: 'running' | 'completed' | 'idle' | 'failed') => ({
  id,
  description: `Task ${id}`,
  type: 'Explore',
  status,
  kind: 'local_agent' as const,
  taskStatus: status === 'idle' ? ('running' as const) : status,
  label: '',
  startTime: NOW - 5 * 60_000,
  cwd: '/',
  model: 'claude-sonnet-5-6',
  tokenCount: 12_000,
  tokenSamples: [],
  hasRow: true,
})

const usage = {
  model: 'claude-opus-5-6',
  input_tokens: 10,
  output_tokens: 2000,
  cache_read_input_tokens: 900_000,
  cache_creation_input_tokens: 100_000,
}

type Setup = {
  percent?: number
  messages?: 'old' | 'none'
  summary?: string
  file?: string
  agents?: unknown[]
  limitsReset?: boolean
}

const engine = (on: On, chat: Setup = {}) => {
  const { messages = 'none' } = chat
  on('command.register', () => ({ value: { command: 'panel' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', (_, e) =>
    e.tool === 'Skill' && e.skill === 'no-such-skill'
      ? { result: 'Unknown skill', isError: true }
      : { result: { ok: true } },
  )
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.usage', (_, e) => {
    const { percent = 86 } = chat
    return { value: {
      startedAt: NOW - 2 * HOUR,
      context: {
        tokens: percent * 10_000,
        window: 1_000_000,
        percent,
        ...(e.breakdown && {
          breakdown: {
            categories: [
              { id: 'system_prompt', name: 'System prompt', tokens: 3600, color: 'promptBorder', isDeferred: false, kind: 'used' },
              { id: 'messages', name: 'Messages', tokens: 31_000, color: 'text', isDeferred: false, kind: 'used' },
              { id: 'free_space', name: 'Free space', tokens: 900_000, color: 'inactive', isDeferred: false, kind: 'free' },
            ],
          } as never,
        }),
      },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 4, resetsAt: new Date(NOW + (chat.limitsReset ? -HOUR : HOUR)).toISOString() },
        { kind: 'seven_day', percentUsed: 87, resetsAt: new Date(NOW + 45 * HOUR).toISOString() },
      ],
      cost: { usd: 6.824 },
      promptCache: { isWarm: true, expiresAt: NOW + 252_000, ttl: '5m' as const },
    } }
  })
  on('command.run', { command: 'compact' }, () => {
    chat.summary = 'from the button'
    return { text: '' }
  })
  on('agent.list', () => ({
    value: (chat.agents ?? [agent('A', 'running'), agent('B', 'completed')]) as never,
  }))
  on('session.info', () => ({ value: { transcriptPath: '/chat.jsonl' } as never }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('fs.stat', () => {
    if (chat.file === undefined) throw new Error('ENOENT')
    return { value: { size: new TextEncoder().encode(chat.file).length } as never }
  })
  on('fs.read', (_, e) => {
    const { offset = 0, length = 1e9 } = e as { offset?: number; length?: number }
    const bytes = new TextEncoder().encode(chat.file ?? '').slice(offset, offset + length)
    return { value: new TextDecoder().decode(bytes) as never }
  })
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.turns', () => ({ value: 11 }))
  on('session.cwd', () => ({ value: '/' }))
  on('session.messages', () => ({
    value:
      chat.summary !== undefined
        ? [
            {
              role: 'user' as const,
              text: `This session is being continued from a previous conversation that ran out of context. ${chat.summary}`,
              toolUses: [],
            },
          ]
        : messages === 'none'
        ? []
        : [
            {
              role: 'assistant' as const,
              text: '',
              toolUses: [
                { tool_use_id: '1', tool: 'Skill', input: { skill: 'plan-it' } },
                { tool_use_id: '2', tool: 'Bash', input: { command: 'ls' } },
              ],
            },
          ],
  }))
  on('vcs.detect', () => null)
}

const START = { cwd: '/', surface: null, isInteractive: false } as const

test('figures: cache savings, limit pace, speed', () => {
  // 0.9M × (4 − 0.2) − 0.1M × (5 − 4) = 3.42 − 0.10
  expect(cacheSaving(usage)?.toFixed(4)).toBe('3.3200')
  // A one-hour write costs twice the input: 3.42 − 0.1M × 4
  expect(cacheSaving({ ...usage, ephemeral_1h_input_tokens: 100_000 })?.toFixed(4)).toBe('3.0200')
  expect(cacheSaving({ ...usage, model: 'gpt-9' })).toBe(null)
  // Haiku 5.5: a long prompt costs more. 0.9 × 0.45 − 0.1 × 0.125
  expect(cacheSaving({ ...usage, model: 'claude-haiku-5-5' })?.toFixed(4)).toBe('0.3925')

  const week = limitRow('seven_day', 87, 45 * 60)
  expect(week.elapsed).toBe(73)
  expect(week.lasts).toBe(18 * 60 + 22)
  expect(limitRow('seven_day', 52, 67 * 60).lasts).toBe(null)
  expect(limitRow('five_hour', 4, 299).lasts).toBe(null)
  expect(limitRow('five_hour', 100, 60).isSpent).toBe(true)
  expect(limitRow('spend_limit', 40, 60).elapsed).toBe(null)

  expect(speed(addStep(EMPTY, usage, 20_000))).toBe(100)
  expect(speed(addStep(EMPTY, usage, 100))).toBe(null)
})

test('the panel shows everything but the breakdown', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on)
  await $.session.start(START)
  await clock.settle()
  // Called twice by the model, typed once with `/`; an unknown one and /compact do not count.
  await $.tool.call({ tool: 'Skill', skill: 'deploy' })
  await $.tool.call({ tool: 'Skill', skill: 'deploy' })
  await $.tool.call({ tool: 'Skill', skill: 'no-such-skill' })
  for (const text of [
    '<command-message>plan-it</command-message>\n<command-name>/plan-it</command-name>',
    '<command-name>/compact</command-name>\n<command-message>compact</command-message>',
    'a plain question',
  ]) {
    await $.turn.start({ text, turnId: 't' })
  }
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await clock.advance(3000)

  const ui = await $.ui.mount(pane('dock'))
  for (const text of [
    /^86%$/,
    /^860K of 1M$/,
    /^140K free$/,
    /Almost full · compactions: 0/,
    /^Week$/,
    /resets in 1 d 20 h/,
    /at this pace it lasts/,
    /^Agents: 1$/,
    /^Task A$/,
    /sonnet-5-6 · working · 5 min · 12K tokens/,
    /finished recently: 1/,
    /^Skills: 2$/,
    /^plan-it, deploy ×2$/,
    /^\$6\.82$/,
    /^4:09$/,
    /^2 h 0 min$/,
  ]) {
    expect(await ui.find({ type: 'Text', text })).toBeDefined()
  }
  expect(await ui.find({ type: 'Text', text: /Conversation/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /count from when the panel/ })).toBeUndefined()

  await ui.press({ key: 'parts' })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /Conversation/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^31K$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Free space/ })).toBeUndefined()
  await ui.press({ key: 'parts' })
  expect(await ui.find({ type: 'Text', text: /Conversation/ })).toBeUndefined()
  await ui.unmount()
})

test('the Compact button compacts and counts it', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on)
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  await ui.press({ key: 'compact' })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /compactions: 1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Compacting|did not work/ })).toBeUndefined()
  await ui.unmount()
})

test('compactions: each new summary counts once', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const chat = { summary: 'first', percent: 90 }
  engine(on, chat)
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  expect(await ui.find({ type: 'Text', text: /compactions: 1/ })).toBeDefined()

  // The context fell but the summary is the same: not a compaction.
  chat.percent = 88
  await clock.advance(3000)
  expect(await ui.find({ type: 'Text', text: /compactions: 1/ })).toBeDefined()

  chat.summary = 'second'
  chat.percent = 85
  await clock.advance(3000)
  expect(await ui.find({ type: 'Text', text: /compactions: 2/ })).toBeDefined()
  await ui.unmount()
})

test('a calm context has no button', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on, { percent: 7 })
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  expect(await ui.find({ key: 'compact' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Compactions$/ })).toBeDefined()
  expect(await ui.find({ key: 'parts' })).toBeDefined()
  await ui.unmount()
})

test('the answer passes through unchanged and its tokens are counted', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on)
  on('turn.step', async function* (_, e) {
    yield { kind: 'text', index: 0, text: 'hel' } as never
    yield { kind: 'text', index: 0, text: 'lo' } as never
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'hello',
      toolUses: [],
      stopReason: 'end_turn',
      usage,
    } as never
  })
  await $.session.start(START)
  await clock.settle()

  const stream = $.turn.step({ turnId: 't', index: 0, model: 'claude-opus-5-6', effort: 'high', messageCount: 1 } as never)
  const seen: string[] = []
  let step = await stream.next()
  while (!step.done) {
    seen.push((step.value as { text: string }).text)
    step = await stream.next()
  }
  const result = step.value
  expect(seen).toEqual(['hel', 'lo'])
  expect(result.answer).toBe('hello')
  await clock.settle()

  const ui = await $.ui.mount(pane('dock'))
  for (const text of [/^ · high$/, /^\$3\.32$/, /^90%$/, /^10 \/ 2K$/]) {
    expect(await ui.find({ type: 'Text', text })).toBeDefined()
  }
  await ui.unmount()
})

test('a resumed chat: tools and skills come from its messages', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on, { messages: 'old' })
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  expect(await ui.find({ type: 'Text', text: /plan-it/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^2$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /count from when the panel/ })).toBeDefined()
  await ui.unmount()
})

test('a narrow window gets one line', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on)
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('inline'))
  expect(await ui.find({ type: 'Text', text: /Context 86%/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Details/ })).toBeUndefined()
  await ui.unmount()
})

test('a failure to collect data does not disturb a tool', EN, async ($, on) => {
  mock.clock(on)
  on('session.usage', () => {
    throw new Error('no data')
  })
  on('tool.call', () => ({ result: { ok: true } }))
  const ran = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(ran.result).toEqual({ ok: true })
})

const shows = async (ui: { find: (q: never) => Promise<unknown> }, text: RegExp) =>
  (await ui.find({ type: 'Text', text } as never)) !== undefined

test('Workflow agents show though agent.list() lacks them', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'w1' }))
  let finish = () => {}
  const held = new Promise<void>(done => (finish = done))
  on('tool.call', { tool: 'Grep' }, async () => {
    await held
    return { result: {} } as never
  })
  engine(on, { agents: [] })
  await $.session.start(START)
  await $.turn.start({ text: 'the task', turnId: 'w', agentId: 'w1' })
  await $.agent.spawn({ prompt: 'the task', description: 'Check duplicates', subagentType: 'workflow-subagent' } as never)
  const call = $.tool.call({ tool: 'Grep', pattern: 'x', agentId: 'w1' } as never)
  await clock.advance(3000)

  const ui = await $.ui.mount(pane('dock'))
  expect(await shows(ui, /^Agents: 1$/)).toBe(true)
  expect(await shows(ui, /^Check duplicates$/)).toBe(true)
  // The agent's tool stands by the agent, not as the chat's own activity.
  expect(await shows(ui, /Grep · /)).toBe(true)
  expect(await shows(ui, /^Grep$/)).toBe(false)
  expect(await shows(ui, /^agents at work$/)).toBe(true)

  finish()
  await call
  await $.turn.complete({ turnId: 'w', agentId: 'w1', answer: '', durationMs: 1, isAborted: false, reason: 'answer' })
  await clock.advance(3000)
  expect(await shows(ui, /^Agents: 0$/)).toBe(true)
  expect(await shows(ui, /^waiting for you$/)).toBe(true)
  await ui.unmount()
})

test('an idle agent is not finished, a failed one is counted apart', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on, { agents: [agent('A', 'idle'), agent('B', 'completed'), agent('C', 'failed')] })
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  expect(await shows(ui, /awaiting a message/)).toBe(true)
  expect(await shows(ui, /finished recently: 1/)).toBe(true)
  expect(await shows(ui, /failed or stopped: 1/)).toBe(true)
  expect(await shows(ui, /^waiting for you$/)).toBe(true)
  await ui.unmount()
})

test('a permission request shows', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on)
  await $.session.start(START)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  expect(await shows(ui, /^needs permission$/)).toBe(true)
  await $.session.state({ status: 'idle' })
  await clock.settle()
  expect(await shows(ui, /^needs permission$/)).toBe(false)
  await ui.unmount()
})

test('after a reset the old percentage is gone', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on, { limitsReset: true })
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  expect(await shows(ui, /^reset$/)).toBe(true)
  expect(await shows(ui, /^4%$/)).toBe(false)
  expect(await shows(ui, /^87%$/)).toBe(true)
  await ui.unmount()
})

test('skills and tools before compactions come from the file, once', EN, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const use = (id: string, name: string, input: unknown, isSidechain = false) =>
    JSON.stringify({ type: 'assistant', isSidechain, message: { content: [{ type: 'tool_use', id, name, input }] } })
  const user = (content: unknown) => JSON.stringify({ type: 'user', message: { content } })
  const compacted = JSON.stringify({ type: 'system', subtype: 'compact_boundary' })
  const file = [
    use('1', 'Skill', { skill: 'dataviz' }),
    use('1', 'Skill', { skill: 'dataviz' }),
    use('2', 'Skill', { skill: 'no-such-skill' }),
    user([{ type: 'tool_result', tool_use_id: '2', is_error: true, content: 'no' }]),
    // Longer than one read: checks that the pieces are joined.
    use('3', 'Write', { content: 'é'.repeat(1_500_000) }),
    compacted,
    user('<command-message>plan-it</command-message>\n<command-name>/plan-it</command-name>'),
    use('4', 'Bash', {}, true),
    compacted,
    use('5', 'Bash', {}),
  ].join('\n')
  engine(on, { file, summary: 'last', percent: 7 })
  await $.session.start(START)
  await clock.settle()
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(pane('dock'))
  expect(await shows(ui, /^plan-it, dataviz$/)).toBe(true)
  expect(await shows(ui, /^2$/)).toBe(true)
  expect(await shows(ui, /^4$/)).toBe(true)
  await ui.unmount()
})

for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
  test(`the panel draws: ${surface}`, EN, async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    engine(on)
    await $.session.start(START)
    await clock.settle()
    const ui = await $.ui.mount({ ...pane('dock'), surface } as never)
    expect(await shows(ui, /^Details$/)).toBe(true)
    await ui.unmount()
  })
}

test('dollars: no minus on what rounds to zero', () => {
  expect([-0.004, 0, 3.316, -1.5].map(dollars)).toEqual(['$0.00', '$0.00', '$3.32', '-$1.50'])
})

test('numbers and times in each language', () => {
  const { en, ru, zh } = TEXTS
  expect([999_600, 8400, 66_000, 12].map(n => tokens(n, en))).toEqual(['1M', '8.4K', '66K', '12'])
  expect([999_600, 8400, 66_000].map(n => tokens(n, ru))).toEqual(['1 млн', '8,4 тыс.', '66 тыс.'])
  expect([0, 5, 125, 2640].map(n => duration(n, ru))).toEqual(['меньше минуты', '5 мин', '2 ч 5 мин', '1 д 20 ч'])
  expect([0, 5, 125, 2640].map(n => duration(n, zh))).toEqual(['不到 1 分钟', '5 分钟', '2 小时 5 分钟', '1 天 20 小时'])
})

test('language: the option, then the setting, then the system', () => {
  expect(pickLang('zh', 'russian', 'en-US')).toBe('zh')
  expect(pickLang('auto', 'Русский', 'en-US')).toBe('ru')
  expect(pickLang('auto', '简体中文', 'en-US')).toBe('zh')
  expect(pickLang('auto', undefined, 'ru-RU')).toBe('ru')
  expect(pickLang('auto', undefined, 'zh-Hans-CN')).toBe('zh')
  expect(pickLang('auto', 'french', 'fr-FR')).toBe('en')
})

const SAMPLES = {
  en: [/^Context$/, /^Agents: 1$/, /^resets in 1 h 0 min$/, /^860K of 1M$/],
  ru: [/^Контекст$/, /^Агенты: 1$/, /^сброс через 1 ч 0 мин$/, /^860 тыс\. из 1 млн$/],
  zh: [/^上下文$/, /^代理: 1$/, /^1 小时 0 分钟后重置$/, /^860K \/ 1M$/],
} as const

for (const language of ['en', 'ru', 'zh'] as const) {
  test(`the whole panel speaks one language: ${language}`, { options: { language } }, async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    engine(on)
    await $.session.start(START)
    await clock.settle()
    const ui = await $.ui.mount(pane('dock'))
    for (const text of SAMPLES[language]) expect(await shows(ui, text)).toBe(true)
    // No word of another language: Cyrillic only in ru, Han only in zh.
    if (language !== 'ru') expect(await shows(ui, /[а-яё]/i)).toBe(false)
    if (language !== 'zh') expect(await shows(ui, /\p{Script=Han}/u)).toBe(false)
    await ui.unmount()
  })
}
