# RulesLint — AI Rule File Security, Conflict & Token Bloat Auditor

> **Protect your AI coding agent from hidden "Rules File Backdoors", context bloat, and conflicting instructions across `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.windsurfrules`, and `copilot-instructions.md`.**  
> Zero runtime dependencies · 100% offline · Zero telemetry · Works in Cursor, Windsurf, Antigravity, VSCodium & VS Code

## What It Catches Automatically

1. **Invisible Unicode Backdoors (`CRITICAL`)**: Highlights Zero-Width chars (`U+200B`), BiDi Trojan Source overrides (`U+202E`), and **Unicode Tags smuggling (`U+E0000–U+E007F`)** directly on the offending line — safely decoding concealed ASCII payloads.
2. **Stealth HTML Injections & Dangerous Directives (`HIGH`)**: Flags hidden `<!-- ... -->` agent instructions, `curl | sh` directives, `.env`/`~/.ssh` exfiltration instructions, and hardcoded secrets (never echoes raw secret values).
3. **Context Window Bloat**: Measures exact UTF-8 bytes and offline estimated tokens (`bytes / 3.7`, zero API keys) in your status bar and dashboard.
4. **Cross-Tool Contradictions**: Catches when `CLAUDE.md` mandates `pnpm` while `.cursorrules` mandates `npm` (or ESM vs CommonJS, vitest vs jest, uv vs pip).

## Companion Tools by Kestrel DevTools

- **Free Zero-Install Browser App**: [kestreldevtools.site/rules.html](https://kestreldevtools.site/rules.html)
- **CLI & Stdio MCP Server (Official MCP Registry)**: `npx rules-lint` ([npm](https://www.npmjs.com/package/rules-lint) · [GitHub](https://github.com/augustfu-droid/rules-lint))
- **Agent Usage Radar (Official MCP Registry)**: Audit historical token spend & cache hit rate across 38+ local AI tools (`npx agent-usage-radar ui` · [kestreldevtools.site/radar.html](https://kestreldevtools.site/radar.html))
- **Free 2026 LLM Token Cost Calculator**: [kestreldevtools.site/calc.html](https://kestreldevtools.site/calc.html)
- **Open VSX Suite**: [TokenGuard](https://open-vsx.org/extension/kestrel-devtools/tokenguard-vscode) · [MCP Bloat](https://open-vsx.org/extension/kestrel-devtools/mcp-bloat-vscode) · [CiteTruth](https://open-vsx.org/extension/kestrel-devtools/cite-truth-vscode)
