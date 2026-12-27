# Context & Limits Panel：Claude Code 侧边面板

[English](README.md) · [Русский](README.ru.md) · **简体中文**

![VS Code](https://img.shields.io/badge/VS%20Code-Claude%20Code%20extension-007ACC) ![Claude Desktop](https://img.shields.io/badge/Claude%20Desktop-supported-D97757) ![License: MIT](https://img.shields.io/badge/license-MIT-green)

**上下文、限额、代理、技能和费用，集中在一个侧边面板中。** 一眼就能看到：上下文用了多少、限额还能撑多久、代理在做什么、这次对话花了多少钱。

它是一个 mod，也就是直接在 Claude Code 界面中绘制内容的插件。

| 环境 | |
| --- | --- |
| **VS Code**（通过 Claude Code 扩展） | ✅ 可用 |
| **Claude Desktop**（Claude Code 会话中） | ✅ 可用 |
| 终端 | 仅通过自动化测试，未手动验证 |

<p align="center">
  <img src="docs/panel-zh.png" width="760" alt="VS Code 和 Claude Desktop 中的面板">
  <br><sub>面板的真实输出，使用演示数据绘制。</sub>
</p>

## 显示内容

- **当前状态**：等待你的输入、等待授权、思考中、正在执行工具，或代理运行中。
- **上下文**：已用比例、对话被压缩的次数，以及上下文由哪些部分构成。达到 80% 时会出现**压缩**按钮，点击后运行 `/compact`。
- **限额**：已用比例和重置倒计时。进度条上的刻度表示当前周期已经过去多少。如果用量超过这个进度，面板会提示剩余额度还能用多久。
- **代理**：子代理、团队成员和 Workflow 代理，分别显示模型、当前工具、运行时间和 token 数。失败和已停止的代理单独计数。
- **技能**：本次对话中由 Claude 调用或你通过 `/` 输入的技能。
- **费用与缓存**：按 API 价格估算的费用、缓存节省的金额，以及缓存的剩余有效时间。
- **详情**：时长、分支、提问次数、API 调用、工具调用、token、缓存命中率和速度。

## 安装

**VS Code 和 Claude Desktop。** 在任意终端中运行一次，然后新建对话：

```
claude plugin install context-limits-panel --marketplace ZajinskiyVadim/context-limits-panel
```

**Claude Desktop（不使用终端）。** 点击输入框旁的 **+** → **Plugins** → **Add marketplace**，输入 `ZajinskiyVadim/context-limits-panel`，然后点击 **Add plugin**。

**在 Claude Code 终端会话中：**

```
/plugin install context-limits-panel --marketplace ZajinskiyVadim/context-limits-panel
```

**手动安装。** 把本文件夹复制到 `~/.claude/skills/context-limits-panel`（Windows 为 `%USERPROFILE%\.claude\skills\context-limits-panel`），然后新建一个对话。

面板会自动打开。关闭后可用 `/panel` 重新打开。

已在 Claude Code 2.1.358 上测试。

## 语言

支持英语、俄语和简体中文。默认先使用 Claude Code 的 `language` 设置，其次是系统语言，都不匹配时使用英语。如需手动指定，请将插件的 **Language** 选项设为 `en`、`ru` 或 `zh`。

## 隐私

- 面板不会通过网络发送任何数据，也不会自行请求模型。
- 首次在某个对话中运行时，面板会读取你电脑上该对话的记录文件，以统计之前的工具调用、技能和压缩次数。它只保存数量和技能名称，不保存文本。
- 计数器保存在同一对话的记录文件中。
- 面板不会改动对话内容。它唯一能启动的操作是 `/compact`，而且只在你点击按钮时执行。

## 数据如何统计

- 上下文、限额、费用和缓存倒计时由 Claude Code 提供。费用按 API 价格估算，订阅用户不会因此被扣费。
- 限额数据随模型的回复更新，因此闲置对话中的数字可能比活跃对话中的旧。
- API 调用、token、节省金额和速度由面板统计，包含子代理，从安装面板后开始计算。较早的对话中会有相应提示。
- 安装面板之前的工具调用和技能只统计主对话，不包含子代理内部的调用。
- 计算节省金额需要模型价格，见 `hooks/core.ts` 中的 `PRICES` 表。未知模型显示“—”。价格核对时间为 2026 年 12 月。

## 开发

```
claude plugin validate <文件夹>
claude plugin test <文件夹>
```

所有文字都在 `hooks/texts.ts` 中，文件开头的注释说明了如何添加语言。欢迎改进翻译。

## 许可证

[MIT](LICENSE)
