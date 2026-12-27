// Every word the panel shows. To add a language: extend Lang, add a table here,
// a rule in pickLang and the code to `options` in .claude-plugin/plugin.json.
import type { Activity, Lang } from '../types'

export type Texts = {
  title: string
  command: string
  opened: string
  collecting: string
  activity: Record<Exclude<Activity, 'tool'>, string>
  context: string
  /** Shown before the first answer; the window size follows. */
  noContext: (window: string) => string
  usedOf: (used: string, window: string) => string
  free: (left: string) => string
  compactions: string
  almostFull: (compactions: number) => string
  compact: string
  compacting: string
  compactFailed: string
  breakdown: string
  counting: string
  roughEstimate: string
  parts: Record<string, string>
  limits: Record<string, string>
  resetsIn: (time: string) => string
  isReset: string
  resetNote: string
  limitSpent: string
  lastsFor: (time: string) => string
  agents: string
  noAgents: string
  agent: string
  status: Record<string, string>
  tokens: (n: string) => string
  more: (n: number) => string
  finished: string
  failed: string
  skills: string
  noSkills: string
  apiEstimate: string
  cacheSaved: string
  cacheWarm: string
  cacheCold: string
  details: string
  elapsed: string
  branch: string
  prompts: string
  apiCalls: string
  tools: string
  uncachedAndOutput: string
  cacheHits: string
  speed: string
  perSecond: (n: number) => string
  sincePanel: string
  units: { under: string; minute: string; hour: string; day: string }
  thousand: string
  million: string
  decimal: string
}

const en: Texts = {
  title: 'Session',
  command: 'Open the session panel: context, limits, agents, cache',
  opened: 'The session panel is open.',
  collecting: 'Collecting data…',
  activity: {
    permission: 'needs permission',
    answer: 'needs your answer',
    thinking: 'thinking',
    agents: 'agents at work',
    you: 'waiting for you',
  },
  context: 'Context',
  noContext: window => `shown after the first answer, window ${window}`,
  usedOf: (used, window) => `${used} of ${window}`,
  free: left => `${left} free`,
  compactions: 'Compactions',
  almostFull: n => `Almost full · compactions: ${n}`,
  compact: 'Compact',
  compacting: 'Compacting the conversation…',
  compactFailed: 'That did not work. Type /compact in the chat',
  breakdown: 'What it is made of',
  counting: 'Counting…',
  roughEstimate: 'a rough estimate, may not add up to the total',
  parts: {
    messages: 'Conversation',
    system_tools: 'Tools',
    mcp_tools: 'MCP tools',
    mcp_instructions: 'MCP instructions',
    system_prompt: 'System prompt',
    custom_agents: 'Subagents',
    memory_files: 'Memory',
    skills: 'Skills',
  },
  limits: { five_hour: '5 hours', seven_day: 'Week', spend_limit: 'Spend' },
  resetsIn: time => `resets in ${time}`,
  isReset: 'reset',
  resetNote: 'new figures come with the next answer',
  limitSpent: 'limit reached',
  lastsFor: time => `at this pace it lasts ${time}`,
  agents: 'Agents',
  noAgents: 'none running',
  agent: 'Agent',
  status: { pending: 'starting', running: 'working', waiting: 'waiting', idle: 'awaiting a message' },
  tokens: n => `${n} tokens`,
  more: n => `and ${n} more`,
  finished: 'finished recently',
  failed: 'failed or stopped',
  skills: 'Skills',
  noSkills: 'none used yet',
  apiEstimate: 'API estimate',
  cacheSaved: 'Saved by cache',
  cacheWarm: 'Cache stays warm',
  cacheCold: 'cold',
  details: 'Details',
  elapsed: 'Running for',
  branch: 'Branch',
  prompts: 'Prompts',
  apiCalls: 'API calls',
  tools: 'Tool calls',
  uncachedAndOutput: 'Uncached / output',
  cacheHits: 'Cache hits',
  speed: 'Speed',
  perSecond: n => `${n} tok/s`,
  sincePanel: 'API calls, tokens and savings count from when the panel was installed',
  units: { under: 'under a minute', minute: 'min', hour: 'h', day: 'd' },
  thousand: 'K',
  million: 'M',
  decimal: '.',
}

const ru: Texts = {
  title: 'Сессия',
  command: 'Открыть панель сессии: контекст, лимиты, агенты, кэш',
  opened: 'Панель сессии открыта.',
  collecting: 'Собираю данные…',
  activity: {
    permission: 'ждёт разрешения',
    answer: 'ждёт вашего ответа',
    thinking: 'думает',
    agents: 'работают агенты',
    you: 'ждёт вас',
  },
  context: 'Контекст',
  noContext: window => `появится после ответа, окно ${window}`,
  usedOf: (used, window) => `${used} из ${window}`,
  free: left => `свободно ${left}`,
  compactions: 'Сжатий',
  almostFull: n => `Скоро заполнится · сжатий: ${n}`,
  compact: 'Сжать',
  compacting: 'Сжимаю разговор…',
  compactFailed: 'Не вышло. Наберите в чате /compact',
  breakdown: 'Из чего состоит',
  counting: 'Считаю…',
  roughEstimate: 'грубая оценка, с общим числом может не сойтись',
  parts: {
    messages: 'Разговор',
    system_tools: 'Инструменты',
    mcp_tools: 'Инструменты MCP',
    mcp_instructions: 'Инструкции MCP',
    system_prompt: 'Системный промпт',
    custom_agents: 'Подагенты',
    memory_files: 'Память',
    skills: 'Скилы',
  },
  limits: { five_hour: '5 часов', seven_day: 'Неделя', spend_limit: 'Расходы' },
  resetsIn: time => `сброс через ${time}`,
  isReset: 'сброшен',
  resetNote: 'новые цифры придут со следующим ответом',
  limitSpent: 'лимит исчерпан',
  lastsFor: time => `при таком темпе хватит на ${time}`,
  agents: 'Агенты',
  noAgents: 'сейчас не работают',
  agent: 'Агент',
  status: { pending: 'запускается', running: 'работает', waiting: 'ждёт', idle: 'ждёт сообщения' },
  tokens: n => `${n} токенов`,
  more: n => `и ещё ${n}`,
  finished: 'недавно завершились',
  failed: 'с ошибкой или остановлены',
  skills: 'Скилы',
  noSkills: 'ещё не вызывались',
  apiEstimate: 'Оценка по API',
  cacheSaved: 'Кэш сэкономил',
  cacheWarm: 'Кэш тёплый ещё',
  cacheCold: 'остыл',
  details: 'Подробнее',
  elapsed: 'Идёт',
  branch: 'Ветка',
  prompts: 'Запросов',
  apiCalls: 'Вызовов API',
  tools: 'Инструментов',
  uncachedAndOutput: 'Мимо кэша / выход',
  cacheHits: 'Попадания в кэш',
  speed: 'Скорость',
  perSecond: n => `${n} ток/с`,
  sincePanel: 'вызовы API, токены и экономия — с запуска панели',
  units: { under: 'меньше минуты', minute: 'мин', hour: 'ч', day: 'д' },
  thousand: ' тыс.',
  million: ' млн',
  decimal: ',',
}

const zh: Texts = {
  title: '会话',
  command: '打开会话面板：上下文、限额、代理、缓存',
  opened: '会话面板已打开。',
  collecting: '正在收集数据…',
  activity: {
    permission: '等待授权',
    answer: '等待你的回答',
    thinking: '思考中',
    agents: '代理运行中',
    you: '等待你的输入',
  },
  context: '上下文',
  noContext: window => `首次回复后显示，窗口 ${window}`,
  usedOf: (used, window) => `${used} / ${window}`,
  free: left => `剩余 ${left}`,
  compactions: '压缩次数',
  almostFull: n => `即将用满 · 已压缩 ${n} 次`,
  compact: '压缩',
  compacting: '正在压缩对话…',
  compactFailed: '压缩失败，请在聊天中输入 /compact',
  breakdown: '上下文构成',
  counting: '计算中…',
  roughEstimate: '粗略估算，可能与总数不一致',
  parts: {
    messages: '对话',
    system_tools: '工具',
    mcp_tools: 'MCP 工具',
    mcp_instructions: 'MCP 说明',
    system_prompt: '系统提示词',
    custom_agents: '子代理',
    memory_files: '记忆',
    skills: '技能',
  },
  limits: { five_hour: '5 小时', seven_day: '7 天', spend_limit: '支出' },
  resetsIn: time => `${time}后重置`,
  isReset: '已重置',
  resetNote: '下次回复后更新数据',
  limitSpent: '限额已用完',
  lastsFor: time => `按当前速度还可用 ${time}`,
  agents: '代理',
  noAgents: '当前没有运行',
  agent: '代理',
  status: { pending: '启动中', running: '运行中', waiting: '等待中', idle: '等待消息' },
  tokens: n => `${n} tokens`,
  more: n => `另有 ${n} 个`,
  finished: '最近完成',
  failed: '失败或已停止',
  skills: '技能',
  noSkills: '尚未使用',
  apiEstimate: 'API 费用估算',
  cacheSaved: '缓存节省',
  cacheWarm: '缓存剩余时间',
  cacheCold: '已过期',
  details: '详情',
  elapsed: '已运行',
  branch: '分支',
  prompts: '提问次数',
  apiCalls: 'API 调用',
  tools: '工具调用',
  uncachedAndOutput: '未缓存 / 输出',
  cacheHits: '缓存命中率',
  speed: '速度',
  perSecond: n => `${n} tok/s`,
  sincePanel: 'API 调用、token 和节省金额从安装面板后开始统计',
  units: { under: '不到 1 分钟', minute: '分钟', hour: '小时', day: '天' },
  thousand: 'K',
  million: 'M',
  decimal: '.',
}

export const TEXTS: Record<Lang, Texts> = { en, ru, zh }

const known = (value: unknown): Lang | null => {
  if (typeof value !== 'string') return null
  if (/^(ru\b|russian|рус)/i.test(value)) return 'ru'
  if (/^(zh\b|chinese|中文|汉语|漢語|简体|繁體|mandarin)/i.test(value)) return 'zh'
  return /^(en\b|english)/i.test(value) ? 'en' : null
}

/** The panel's own option, then Claude Code's `language` setting, then the system. */
export const pickLang = (option: unknown, setting: unknown, locale: unknown): Lang =>
  known(option) ?? known(setting) ?? known(locale) ?? 'en'

export const tokens = (n: number, t: Texts): string => {
  const short = (value: number) => value.toFixed(1).replace('.0', '').replace('.', t.decimal)
  if (n >= 999_500) return short(n / 1_000_000) + t.million
  if (n >= 10_000) return Math.round(n / 1000) + t.thousand
  return n >= 1000 ? short(n / 1000) + t.thousand : String(n)
}

export const duration = (minutes: number, { units }: Texts): string => {
  if (minutes < 1) return units.under
  if (minutes < 60) return `${minutes} ${units.minute}`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ${units.hour} ${minutes % 60} ${units.minute}`
  return `${Math.floor(hours / 24)} ${units.day} ${hours % 24} ${units.hour}`
}
