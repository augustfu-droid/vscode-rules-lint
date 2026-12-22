# Changelog

## 1.1.0 (2026-12-22)
- Added multi-pass idempotent invisible Unicode & UTF-16 surrogate-reassembly stripping (`UNICODE_REASSEMBLY_EVASION`) and HTML numeric entity (`&#x...;`) payload decoding so split `cu\u200Brl | sh` and nested evasion attacks cannot bypass static rule checks.
- Added automatic discovery and inline auditing for `SKILL.md` (`skills/*/SKILL.md`, `.agents/skills/*/SKILL.md`, `.claude/skills/*/SKILL.md`) plus `SKILL_INJECT` role-breakout & PowerShell `iex (irm ...)` execution detection.

## 1.0.0 (2026-12-10)
- Initial release of **RulesLint** for Cursor, Windsurf, Antigravity, VSCodium, and VS Code.
- Real-time inline diagnostics for hidden Unicode backdoors (Zero-Width, BiDi overrides, Unicode Tags smuggling), stealth HTML comment injections, dangerous exfiltration directives, and plaintext secrets.
- Workspace-wide context token bloat meter (`bytes / 3.7` offline estimate) and cross-tool contradiction detection (`CLAUDE.md` vs `.cursorrules` vs `AGENTS.md`).
