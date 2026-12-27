# Context & Limits Panel for Claude Code

**English** · [Русский](README.ru.md) · [简体中文](README.zh-CN.md)

![VS Code](https://img.shields.io/badge/VS%20Code-Claude%20Code%20extension-007ACC) ![Claude Desktop](https://img.shields.io/badge/Claude%20Desktop-supported-D97757) ![License: MIT](https://img.shields.io/badge/license-MIT-green)

**Context, plan limits, agents, skills and cost in one side panel.** It answers at a glance: how full is the context, how long will my limits last, what are the agents doing, and what does this chat cost.

It is a mod: a plugin that draws in Claude Code's own interface.

| Where | |
| --- | --- |
| **VS Code**, through the Claude Code extension | ✅ works |
| **Claude Desktop**, in Claude Code sessions | ✅ works |
| Terminal | covered by an automated test only, not tried by hand |

<p align="center">
  <img src="docs/panel-en.png" width="760" alt="The panel in VS Code and in Claude Desktop">
  <br><sub>The panel's own output, drawn with demo data.</sub>
</p>

## What it shows

- **What is happening now**: waiting for you, needs permission, thinking, running a tool, or agents at work.
- **Context**: how full it is, how many times the chat was compacted, and what fills it. From 80% a **Compact** button appears, which runs `/compact`.
- **Limits**: usage and time to reset. The mark on the bar shows how much of the window has passed. When you spend faster than that, the panel says how long the rest will last.
- **Agents**: subagents, teammates and Workflow agents, each with its model, current tool, time and tokens. Failed and stopped ones are counted apart.
- **Skills** used in the chat, by Claude or typed with `/`.
- **Cost and cache**: the API cost estimate, what the cache saved, and how long the cache stays warm.
- **Details**: duration, branch, prompts, API calls, tool calls, tokens, cache hits, speed.

## Install

**VS Code and Claude Desktop.** Run this once in any terminal, then start a new chat:

```
claude plugin install context-limits-panel --marketplace ZajinskiyVadim/context-limits-panel
```

**Claude Desktop, without a terminal.** Click **+** next to the prompt box → **Plugins** → **Add marketplace**, enter `ZajinskiyVadim/context-limits-panel`, then **Add plugin**.

**Inside a Claude Code terminal session:**

```
/plugin install context-limits-panel --marketplace ZajinskiyVadim/context-limits-panel
```

**By hand.** Copy this folder to `~/.claude/skills/context-limits-panel` (on Windows, `%USERPROFILE%\.claude\skills\context-limits-panel`) and start a new chat.

The panel opens by itself. If you close it, `/panel` brings it back.

Tested on Claude Code 2.1.358.

## Language

English, Russian and Simplified Chinese. By default the panel follows Claude Code's `language` setting, then your system's language, and falls back to English. To choose one yourself, set the plugin's **Language** option to `en`, `ru` or `zh`.

## Privacy

- The panel sends nothing over the network and makes no model requests of its own.
- When it first runs in a chat, it reads that chat's transcript file on your computer to count earlier tool calls, skills and compactions. It keeps the counts and skill names, not the text.
- Its counters are stored in the same chat's transcript.
- It changes nothing in the conversation. The only thing it can start is `/compact`, and only when you press the button.

## How the figures are counted

- Context, limits, cost and the cache timer come from Claude Code itself. The cost is an estimate at API prices. On a subscription you are not charged this money.
- Limits arrive with the model's answers, so a chat left idle shows older figures than an active one.
- API calls, tokens, savings and speed are counted by the panel, subagents included, from when it was installed. In an older chat a note says so.
- Tool calls and skills from before the panel are counted for the main conversation only, without those inside subagents.
- The savings need the model's price, from the `PRICES` table in `hooks/core.ts`. An unknown model shows "—". Prices were checked in December 2026.

## Development

```
claude plugin validate <folder>
claude plugin test <folder>
```

All the text is in `hooks/texts.ts`; the comment at its top says how to add a language. Corrections to the translations are welcome.

## License

[MIT](LICENSE)
