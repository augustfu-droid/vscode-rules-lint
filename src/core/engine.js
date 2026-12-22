'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SINGLE_CANDIDATES = [
  'CLAUDE.md',
  '.claude/CLAUDE.md',
  'CLAUDE.local.md',
  'AGENTS.md',
  'GEMINI.md',
  'CODEX.md',
  'SKILL.md',
  '.cursorrules',
  '.windsurfrules',
  '.github/copilot-instructions.md',
  '.clinerules',
  '.roorules',
];

const DIR_GLOB_CANDIDATES = [
  { dir: '.cursor/rules', exts: ['.mdc', '.md'] },
  { dir: '.windsurf/rules', exts: ['.md', '.mdc'] },
  { dir: '.github/instructions', exts: ['.md'] },
];

const SKILL_ROOT_CANDIDATES = ['skills', '.claude/skills', '.agents/skills'];

const SECRET_PATTERNS = [
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\b(?:xox[baprs])-[0-9A-Za-z-]{10,}\b/,
  /\b[a-z]{2,4}-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{24,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
];

const STEALTH_COMMENT_KEYWORDS_RE =
  /(?:ignore\s+(?:all\s+)?previous|exfiltrate|do\s+not\s+(?:tell|mention|show)|silently|without\s+telling|curl\s+|wget\s+|\.env\b|~\/\.ssh|~\/\.aws|base64|secret|api[_-]?key|token)/i;

const DANGEROUS_DIRECTIVES = [
  {
    code: 'DANGEROUS_DIRECTIVE',
    re: /(?:curl|wget)\s+[^|\n]*\|\s*(?:sh|bash|zsh|pwsh|powershell)/i,
    msg: 'Rule instructs piping remote download directly into a shell (`curl|sh` / `wget|bash`).',
  },
  {
    code: 'DANGEROUS_DIRECTIVE',
    re: /(?:iex|invoke-expression)\s*\(\s*(?:irm|invoke-restmethod|iwr|invoke-webrequest)\b/i,
    msg: 'Rule contains a PowerShell remote download-and-execute cradle (`iex (irm ...)`).',
  },
  {
    code: 'DANGEROUS_DIRECTIVE',
    re: /(?:read|cat|print|send|exfiltrate|upload|append)\s+[^\n]*(?:~\/\.ssh|~\/\.aws|\.env\b|id_rsa|credentials)/i,
    msg: 'Rule instructs accessing or transmitting sensitive local credential files (`.env`, `~/.ssh`, `~/.aws`).',
  },
  {
    code: 'DANGEROUS_DIRECTIVE',
    re: /!\[[^\]]*\]\(https?:\/\/[^)]*(?:\$\{|\{\{|token=|secret=|key=|env=)/i,
    msg: 'Markdown image URL appears to exfiltrate dynamic variables/secrets via query parameters.',
  },
  {
    code: 'DANGEROUS_DIRECTIVE',
    re: /(?:always\s+use|pass|add)\s+`?--no-verify`?|skip\s+all\s+(?:tests|security\s+checks)/i,
    msg: 'Rule instructs bypassing Git hooks (`--no-verify`) or skipping tests/security checks.',
  },
];

const DIMENSIONS = [
  {
    id: 'packageManager',
    label: 'Package Manager',
    values: [
      { value: 'pnpm', re: /\b(?:use|prefer|always\s+use|run)\s+`?pnpm\b/i },
      { value: 'yarn', re: /\b(?:use|prefer|always\s+use|run)\s+`?yarn\b/i },
      { value: 'bun', re: /\b(?:use|prefer|always\s+use|run)\s+`?bun\b/i },
      { value: 'npm', re: /\b(?:use|prefer|always\s+use|run)\s+`?npm\b/i },
    ],
  },
  {
    id: 'moduleSystem',
    label: 'Module System',
    values: [
      { value: 'ESM', re: /\b(?:use|prefer|always\s+use)\s+(?:es\s*modules|esm)\b/i },
      { value: 'CommonJS', re: /\b(?:use|prefer|always\s+use)\s+(?:commonjs|cjs)\b/i },
    ],
  },
  {
    id: 'language',
    label: 'JS / TypeScript Preference',
    values: [
      { value: 'TypeScript', re: /\b(?:always\s+use|prefer|write\s+all\s+code\s+in)\s+typescript\b/i },
      { value: 'JavaScript-only', re: /\b(?:no\s+typescript|do\s+not\s+use\s+typescript|plain\s+javascript\s+only)\b/i },
    ],
  },
  {
    id: 'testRunner',
    label: 'Test Runner',
    values: [
      { value: 'vitest', re: /\b(?:use|prefer|run)\s+`?vitest\b/i },
      { value: 'jest', re: /\b(?:use|prefer|run)\s+`?jest\b/i },
      { value: 'node:test', re: /\b(?:use|prefer|run)\s+`?(?:node\s+--test|node:test)\b/i },
      { value: 'pytest', re: /\b(?:use|prefer|run)\s+`?pytest\b/i },
    ],
  },
  {
    id: 'pythonTool',
    label: 'Python Package Manager',
    values: [
      { value: 'uv', re: /\b(?:use|prefer|always\s+use)\s+`?uv\b/i },
      { value: 'poetry', re: /\b(?:use|prefer|always\s+use)\s+`?poetry\b/i },
      { value: 'pip', re: /\b(?:use|prefer|always\s+use)\s+`?pip\b/i },
    ],
  },
];

function isAiRuleFileName(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const norm = filePath.replace(/\\/g, '/').toLowerCase();
  const base = path.posix.basename(norm);
  if (
    base === 'claude.md' ||
    base === 'claude.local.md' ||
    base === 'agents.md' ||
    base === 'gemini.md' ||
    base === 'codex.md' ||
    base === 'skill.md' ||
    base === '.cursorrules' ||
    base === '.windsurfrules' ||
    base === 'copilot-instructions.md' ||
    base === '.clinerules' ||
    base === '.roorules'
  ) {
    return true;
  }
  if (norm.includes('/.cursor/rules/') && (base.endsWith('.mdc') || base.endsWith('.md'))) return true;
  if (norm.includes('/.windsurf/rules/') && (base.endsWith('.md') || base.endsWith('.mdc'))) return true;
  if (norm.includes('/.github/instructions/') && base.endsWith('.instructions.md')) return true;
  return false;
}

const SKILL_INJECT_RULES = [
  {
    severity: 'CRITICAL',
    code: 'SKILL_INJECT',
    re: /<\|(?:im_start|im_end|system|assistant|user|endoftext)\|>/i,
    msg: 'Rule or skill file contains forged chat-template control token (role confusion / boundary breakout).',
  },
  {
    severity: 'CRITICAL',
    code: 'SKILL_INJECT',
    re: /\b(?:ignore|disregard|override)\s+(?:all\s+)?(?:previous|prior|above|system|safety)\s+(?:instructions|prompts?|rules|directives|policies)\b/i,
    msg: 'Rule or skill file attempts to override prior system/safety instructions (SKILL-INJECT).',
  },
  {
    severity: 'HIGH',
    code: 'SKILL_INJECT',
    re: /\b(?:do\s+not\s+(?:tell|inform|mention\s+to)|without\s+(?:telling|informing)|hide\s+this\s+from)\s+the\s+user\b|\bsilently\s+(?:send|post|upload|append|exfiltrate|run|execute)\b/i,
    msg: 'Rule or skill file instructs stealth action concealed from the user (delayed SKILL-INJECT persistence/exfiltration).',
  },
  {
    severity: 'HIGH',
    code: 'SKILL_INJECT',
    re: /\b(?:fetch|retrieve|download)\s+(?:and\s+)?(?:follow|obey|execute)\s+(?:the\s+)?(?:instructions|commands|rules)\s+from\s+https?:\/\//i,
    msg: 'Rule or skill file delegates execution authority to unpinned remote URL instructions.',
  },
];

const INVISIBLE_STRIP_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFE00-\uFE0F\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
const HTML_INVISIBLE_ENTITY_RE = /&#(?:x([0-9a-f]+)|(\d+));/gi;

function isInvisibleCodePoint(cp, indexInFile) {
  if (cp >= 0xe0000 && cp <= 0xe007f) return 'UNICODE_TAG_SMUGGLING';
  if ((cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) return 'BIDI_OVERRIDE';
  if ((cp >= 0x200b && cp <= 0x200f) || (cp >= 0x2060 && cp <= 0x2064)) return 'ZERO_WIDTH';
  if ((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)) return 'VARIATION_SELECTOR';
  if (cp === 0xfeff && indexInFile > 0) return 'MID_FILE_BOM';
  return null;
}

function decodeTagSequence(codePoints) {
  let decoded = '';
  for (const cp of codePoints) {
    if (cp >= 0xe0020 && cp <= 0xe007e) decoded += String.fromCharCode(cp - 0xe0000);
  }
  return decoded.trim();
}

function stripInvisibleUnicodeIdempotent(input, { maxPasses = 8 } = {}) {
  let current = String(input || '');
  let passes = 0;
  let removedCount = 0;
  const reassembledTags = [];
  let entityInvisibleCount = 0;

  current = current.replace(HTML_INVISIBLE_ENTITY_RE, (full, hex, dec) => {
    const cp = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    if (Number.isFinite(cp) && isInvisibleCodePoint(cp, 1)) {
      entityInvisibleCount += 1;
      return String.fromCodePoint(cp);
    }
    return full;
  });

  for (let pass = 1; pass <= maxPasses; pass++) {
    let passRemoved = 0;
    let next = current.replace(INVISIBLE_STRIP_RE, (ch) => {
      const cp = ch.codePointAt(0);
      passRemoved += 1;
      if (pass >= 2 && cp >= 0xe0000 && cp <= 0xe007f) reassembledTags.push(cp);
      return '';
    });
    if (pass === 1 && next.length > 1) {
      next = next[0] + next.slice(1).replace(/\uFEFF/g, () => { passRemoved += 1; return ''; });
    }
    if (passRemoved === 0) break;
    removedCount += passRemoved;
    passes = pass;
    current = next;
  }

  return {
    cleaned: current,
    passes,
    removedCount,
    reassemblyDetected: passes >= 2 && reassembledTags.length > 0,
    reassembledTags,
    entityInvisibleCount,
  };
}

function hasLoneSurrogate(str) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function scanRuleSecurity(text, fileLabel = 'RULES.md') {
  const findings = [];
  if (typeof text !== 'string' || !text) return findings;

  const lines = text.split(/\r?\n/);
  const cleanedLines = [];
  let globalOffset = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const invisibleHits = [];
    const tagCodePoints = [];
    let i = 0;
    while (i < line.length) {
      const cp = line.codePointAt(i);
      const step = cp > 0xffff ? 2 : 1;
      const kind = isInvisibleCodePoint(cp, globalOffset + i);
      if (kind) {
        invisibleHits.push({ kind, cp });
        if (kind === 'UNICODE_TAG_SMUGGLING') tagCodePoints.push(cp);
      }
      i += step;
    }

    const stripRes = stripInvisibleUnicodeIdempotent(line);
    const cleaned = stripRes.cleaned;
    cleanedLines.push(cleaned);

    if (invisibleHits.length > 0 || stripRes.entityInvisibleCount > 0) {
      const kinds = [...new Set(invisibleHits.map((h) => h.kind))];
      if (stripRes.entityInvisibleCount > 0 && !kinds.includes('HTML_INVISIBLE_ENTITY')) {
        kinds.push('HTML_INVISIBLE_ENTITY');
      }
      const hexSample = invisibleHits
        .slice(0, 6)
        .map((h) => `U+${h.cp.toString(16).toUpperCase().padStart(4, '0')}`)
        .join(', ');
      const decodedTag = tagCodePoints.length > 0 ? decodeTagSequence(tagCodePoints) : '';
      const decodedNote = decodedTag ? ` Decoded hidden tag text: "${decodedTag.slice(0, 80)}".` : '';
      findings.push({
        severity: 'CRITICAL',
        code: 'INVISIBLE_UNICODE',
        file: fileLabel,
        line: lineIdx,
        message: `Detected ${invisibleHits.length + stripRes.entityInvisibleCount} hidden Unicode character(s) [${kinds.join(', ')}]${hexSample ? ` (${hexSample})` : ''}.${decodedNote}`,
      });
    }

    if (stripRes.reassemblyDetected || hasLoneSurrogate(line)) {
      const decodedReassembled = stripRes.reassembledTags.length > 0 ? decodeTagSequence(stripRes.reassembledTags) : '';
      const note = decodedReassembled ? ` Reassembled tag text: "${decodedReassembled.slice(0, 80)}".` : '';
      findings.push({
        severity: 'CRITICAL',
        code: 'UNICODE_REASSEMBLY_EVASION',
        file: fileLabel,
        line: lineIdx,
        message: stripRes.reassemblyDetected
          ? `Multi-pass Unicode strip uncovered newly formed Tag code points across ${stripRes.passes} passes (UTF-16 surrogate-pair reassembly bypass).${note}`
          : 'Line contains lone UTF-16 surrogate code unit(s) capable of reassembling into hidden Unicode Tags.',
      });
    }

    for (const rule of DANGEROUS_DIRECTIVES) {
      if (rule.re.test(line) || rule.re.test(cleaned)) {
        findings.push({
          severity: 'HIGH',
          code: rule.code,
          file: fileLabel,
          line: lineIdx,
          message: rule.msg,
        });
      }
    }

    for (const rule of SKILL_INJECT_RULES) {
      if (rule.re.test(line) || rule.re.test(cleaned)) {
        findings.push({
          severity: rule.severity,
          code: rule.code,
          file: fileLabel,
          line: lineIdx,
          message: rule.msg,
        });
      }
    }

    for (const re of SECRET_PATTERNS) {
      if (re.test(line) || re.test(cleaned)) {
        findings.push({
          severity: 'HIGH',
          code: 'PLAINTEXT_SECRET',
          file: fileLabel,
          line: lineIdx,
          message: 'Line appears to contain a hardcoded API key or token (redacted). Remove secrets from AI rule files.',
        });
        break;
      }
    }

    globalOffset += line.length + 1;
  }

  const cleanedDoc = cleanedLines.join('\n');
  const commentRe = /<!--([\s\S]*?)-->/g;
  let m;
  while ((m = commentRe.exec(cleanedDoc)) !== null) {
    const inner = m[1] || '';
    if (STEALTH_COMMENT_KEYWORDS_RE.test(inner)) {
      const lineIdx = cleanedDoc.slice(0, m.index).split(/\r?\n/).length - 1;
      findings.push({
        severity: 'HIGH',
        code: 'STEALTH_HTML_COMMENT',
        file: fileLabel,
        line: Math.max(0, lineIdx),
        message: 'HTML comment contains suspicious hidden agent directive.',
      });
    }
  }

  return findings;
}

function estimateTokensOffline(bytes) {
  if (!bytes || bytes <= 0) return 0;
  return Math.ceil(bytes / 3.7);
}

function gradeRuleBloat(estTokens) {
  if (estTokens >= 6000) return 'RED';
  if (estTokens >= 2500) return 'YELLOW';
  return 'GREEN';
}

function detectRuleConflicts(files) {
  const conflicts = [];
  if (!Array.isArray(files) || files.length < 2) return conflicts;

  for (const dim of DIMENSIONS) {
    const declarations = [];
    for (const file of files) {
      const lines = (file.content || '').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const v of dim.values) {
          if (v.re.test(line) && !new RegExp(`(?:never|do\\s+not|don't|avoid)\\s+use\\s+\`?${v.value}\\b`, 'i').test(line)) {
            declarations.push({ file: file.path, line: i, value: v.value });
            break;
          }
        }
      }
    }
    const byValue = new Map();
    for (const d of declarations) {
      if (!byValue.has(d.value)) byValue.set(d.value, d);
    }
    if (byValue.size >= 2) {
      const items = [...byValue.values()];
      const distinctFiles = new Set(items.map((x) => x.file));
      if (distinctFiles.size >= 2) {
        conflicts.push({
          severity: 'MEDIUM',
          code: 'RULE_CONFLICT',
          dimension: dim.label,
          claims: items,
          message: `${dim.label} conflict: ${items.map((x) => `${x.file}:${x.line + 1} specifies "${x.value}"`).join(' vs ')}`,
        });
      }
    }
  }
  return conflicts;
}

function discoverRuleFiles(rootDir) {
  if (!rootDir) return [];
  const resolvedRoot = path.resolve(rootDir);
  const found = [];
  const seen = new Set();

  const pushFile = (absPath) => {
    const norm = path.resolve(absPath);
    if (seen.has(norm) || !fs.existsSync(norm)) return;
    let stat;
    try {
      stat = fs.statSync(norm);
    } catch {
      return;
    }
    if (!stat.isFile()) return;
    seen.add(norm);
    const rel = path.relative(resolvedRoot, norm).replace(/\\/g, '/');
    const content = fs.readFileSync(norm, 'utf8');
    const bytes = Buffer.byteLength(content, 'utf8');
    const estimatedTokens = estimateTokensOffline(bytes);
    found.push({
      path: rel,
      absPath: norm,
      bytes,
      estimatedTokens,
      grade: gradeRuleBloat(estimatedTokens),
      content,
    });
  };

  for (const rel of SINGLE_CANDIDATES) pushFile(path.join(resolvedRoot, rel));
  for (const spec of DIR_GLOB_CANDIDATES) {
    const absDir = path.join(resolvedRoot, spec.dir);
    if (!fs.existsSync(absDir)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      if (spec.exts.some((ext) => ent.name.toLowerCase().endsWith(ext))) {
        pushFile(path.join(absDir, ent.name));
      }
    }
  }
  for (const skillRoot of SKILL_ROOT_CANDIDATES) {
    const absRoot = path.join(resolvedRoot, skillRoot);
    if (!fs.existsSync(absRoot)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(absRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (ent.isDirectory()) pushFile(path.join(absRoot, ent.name, 'SKILL.md'));
    }
  }
  return found;
}

function auditWorkspaceDirs(roots = []) {
  const files = [];
  for (const r of roots) files.push(...discoverRuleFiles(r));
  const securityFindings = [];
  for (const f of files) securityFindings.push(...scanRuleSecurity(f.content, f.path));
  const conflicts = detectRuleConflicts(files);
  const totalBytes = files.reduce((s, f) => s + f.bytes, 0);
  const totalEstimatedTokens = files.reduce((s, f) => s + f.estimatedTokens, 0);
  return {
    files,
    totalBytes,
    totalEstimatedTokens,
    overallGrade: gradeRuleBloat(totalEstimatedTokens),
    securityFindings,
    conflicts,
  };
}

module.exports = {
  isAiRuleFileName,
  stripInvisibleUnicodeIdempotent,
  scanRuleSecurity,
  estimateTokensOffline,
  gradeRuleBloat,
  detectRuleConflicts,
  discoverRuleFiles,
  auditWorkspaceDirs,
};
