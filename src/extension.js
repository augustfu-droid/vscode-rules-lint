'use strict';

const crypto = require('node:crypto');
const vscode = require('vscode');
const {
  isAiRuleFileName,
  scanRuleSecurity,
  auditWorkspaceDirs,
} = require('./core/engine');

let diagnosticCollection;
let statusBarItem;
let dashboardPanel;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRoots() {
  return (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
}

function updateDocDiagnostics(doc) {
  if (!doc || !diagnosticCollection) return;
  if (!isAiRuleFileName(doc.uri.fsPath)) return;

  const findings = scanRuleSecurity(doc.getText(), doc.fileName);
  const diags = findings.map((f) => {
    const lineIdx = Math.min(Math.max(0, f.line || 0), Math.max(0, doc.lineCount - 1));
    const range = doc.lineAt(lineIdx).range;
    const sev =
      f.severity === 'CRITICAL' || f.severity === 'HIGH'
        ? vscode.DiagnosticSeverity.Error
        : vscode.DiagnosticSeverity.Warning;
    const d = new vscode.Diagnostic(range, `[RulesLint · ${f.code}] ${f.message}`, sev);
    d.source = 'RulesLint';
    d.code = f.code;
    return d;
  });
  diagnosticCollection.set(doc.uri, diags);
}

function refreshStatusBar() {
  if (!statusBarItem) return;
  const audit = auditWorkspaceDirs(getRoots());
  const critOrHigh = audit.securityFindings.filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH').length;
  const tokLabel = audit.totalEstimatedTokens > 0 ? ` · ~${(audit.totalEstimatedTokens / 1000).toFixed(1)}K tok` : '';
  const alertLabel =
    critOrHigh > 0
      ? ` · ${critOrHigh} backdoor alert(s)`
      : audit.conflicts.length > 0
        ? ` · ${audit.conflicts.length} conflict(s)`
        : '';

  statusBarItem.text = `${critOrHigh > 0 ? '$(error)' : audit.conflicts.length > 0 ? '$(warning)' : '$(shield)'} Rules: ${audit.files.length}${tokLabel}${alertLabel}`;
  statusBarItem.tooltip =
    critOrHigh > 0
      ? `RulesLint: ${critOrHigh} CRITICAL/HIGH security alert(s) in AI rule files! Click to inspect.`
      : `RulesLint: ${audit.files.length} AI rule file(s) (~${audit.totalEstimatedTokens.toLocaleString()} est. tokens). Click to open dashboard.`;

  if (critOrHigh > 0) {
    statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
  } else if (audit.conflicts.length > 0 || audit.overallGrade === 'RED') {
    statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
  } else {
    statusBarItem.backgroundColor = undefined;
  }
  statusBarItem.show();
}

function renderDashboardHtml(audit) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const fileRows = audit.files.length
    ? audit.files
        .map(
          (f) => `<tr>
            <td><code>${escapeHtml(f.path)}</code></td>
            <td>${f.bytes.toLocaleString()} B</td>
            <td>~${f.estimatedTokens.toLocaleString()} tok</td>
            <td><span class="b b-${escapeHtml(f.grade.toLowerCase())}">${escapeHtml(f.grade)}</span></td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="4" class="empty">No AI rule files found in workspace (checked CLAUDE.md, AGENTS.md, SKILL.md, .cursorrules, .windsurfrules, copilot-instructions.md).</td></tr>';

  const secItems = audit.securityFindings.length
    ? audit.securityFindings
        .map(
          (f) => `<li><span class="b b-${f.severity === 'CRITICAL' ? 'red' : 'yellow'}">${escapeHtml(f.severity)}</span> <code>${escapeHtml(f.file)}:${f.line + 1}</code> [${escapeHtml(f.code)}] — ${escapeHtml(f.message)}</li>`
        )
        .join('')
    : '<li class="ok">No hidden Unicode backdoors, stealth HTML injections, or plaintext secrets detected.</li>';

  const conflictItems = audit.conflicts.length
    ? audit.conflicts
        .map((c) => `<li><span class="b b-yellow">CONFLICT</span> ${escapeHtml(c.message)}</li>`)
        .join('')
    : '<li class="ok">No cross-tool contradictions detected across rule files.</li>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>RulesLint Dashboard</title>
<style>
  body { font-family: var(--vscode-font-family, system-ui, sans-serif); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 18px 22px; line-height: 1.5; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  .sub { opacity: 0.78; margin: 0 0 16px; font-size: 13px; }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 18px; }
  button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 7px 14px; border-radius: 5px; cursor: pointer; font-weight: 600; }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 20px; }
  .card { background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.25)); border-radius: 8px; padding: 12px 14px; }
  .card .k { font-size: 11px; text-transform: uppercase; opacity: 0.72; }
  .card .v { font-size: 22px; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 18px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid rgba(128,128,128,0.2); }
  .b { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .b-green { background: rgba(16,185,129,0.18); color: #10b981; }
  .b-yellow { background: rgba(245,158,11,0.2); color: #f59e0b; }
  .b-red { background: rgba(239,68,68,0.2); color: #ef4444; }
  ul { padding-left: 18px; margin: 6px 0 18px; }
  li { margin-bottom: 6px; font-size: 13px; }
  .ok { color: #10b981; list-style: none; }
  .empty { opacity: 0.7; font-style: italic; }
  .footer { margin-top: 20px; padding-top: 12px; border-top: 1px solid rgba(128,128,128,0.2); font-size: 12px; opacity: 0.8; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
  a { color: var(--vscode-textLink-foreground); text-decoration: none; }
</style>
</head>
<body>
  <h1>RulesLint — AI Rule Security &amp; Bloat Dashboard</h1>
  <p class="sub">100% offline · Exact UTF-8 bytes &amp; offline estimated tokens (bytes / 3.7) · Zero telemetry</p>

  <div class="actions">
    <button id="btnRefresh">Rescan Workspace</button>
    <button id="btnCli" class="secondary">Copy npx rules-lint</button>
  </div>

  <div class="cards">
    <div class="card"><div class="k">Rule Files</div><div class="v">${audit.files.length}</div></div>
    <div class="card"><div class="k">Est. Tokens</div><div class="v">~${audit.totalEstimatedTokens.toLocaleString()}</div></div>
    <div class="card"><div class="k">Security Alerts</div><div class="v">${audit.securityFindings.length}</div></div>
    <div class="card"><div class="k">Conflicts</div><div class="v">${audit.conflicts.length}</div></div>
  </div>

  <h2>Workspace AI Rule Files</h2>
  <table><thead><tr><th>File</th><th>UTF-8 Bytes</th><th>Est. Tokens</th><th>Grade</th></tr></thead><tbody>${fileRows}</tbody></table>

  <h2>Security &amp; Hidden Backdoor Findings</h2>
  <ul>${secItems}</ul>

  <h2>Cross-Tool Contradictions</h2>
  <ul>${conflictItems}</ul>

  <div class="footer">
    <span>CLI &amp; MCP Server: <code>npx rules-lint</code></span>
    <span>Free Web App: <a href="https://kestreldevtools.site/rules.html">kestreldevtools.site/rules.html</a> · <a href="https://kestreldevtools.site/">Kestrel DevTools</a></span>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('btnRefresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
    document.getElementById('btnCli').addEventListener('click', () => vscode.postMessage({ type: 'copyCli' }));
  </script>
</body>
</html>`;
}

function openDashboard() {
  const audit = auditWorkspaceDirs(getRoots());
  if (!dashboardPanel) {
    dashboardPanel = vscode.window.createWebviewPanel(
      'rulesLintDashboard',
      'RulesLint Auditor',
      vscode.ViewColumn.One,
      { enableScripts: true }
    );
    dashboardPanel.onDidDispose(() => {
      dashboardPanel = undefined;
    });
    dashboardPanel.webview.onDidReceiveMessage(async (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'refresh') {
        refreshStatusBar();
        if (dashboardPanel) dashboardPanel.webview.html = renderDashboardHtml(auditWorkspaceDirs(getRoots()));
      } else if (msg.type === 'copyCli') {
        await vscode.env.clipboard.writeText('npx rules-lint');
        vscode.window.showInformationMessage('Copied "npx rules-lint" to clipboard.');
      }
    });
  } else {
    dashboardPanel.reveal(vscode.ViewColumn.One);
  }
  dashboardPanel.webview.html = renderDashboardHtml(audit);
}

function activate(context) {
  diagnosticCollection = vscode.languages.createDiagnosticCollection('rules-lint');
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  statusBarItem.command = 'rulesLint.openDashboard';

  context.subscriptions.push(
    diagnosticCollection,
    statusBarItem,
    vscode.commands.registerCommand('rulesLint.openDashboard', openDashboard),
    vscode.commands.registerCommand('rulesLint.auditWorkspace', () => {
      refreshStatusBar();
      openDashboard();
    }),
    vscode.commands.registerCommand('rulesLint.auditActiveFile', () => {
      const ed = vscode.window.activeTextEditor;
      if (ed) {
        updateDocDiagnostics(ed.document);
        vscode.window.showInformationMessage('RulesLint: audited active rule file.');
      } else {
        openDashboard();
      }
    }),
    vscode.commands.registerCommand('rulesLint.copyCliCommand', async () => {
      await vscode.env.clipboard.writeText('npx rules-lint');
      vscode.window.showInformationMessage('Copied "npx rules-lint" to clipboard.');
    }),
    vscode.workspace.onDidOpenTextDocument(updateDocDiagnostics),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      updateDocDiagnostics(doc);
      refreshStatusBar();
    }),
    vscode.workspace.onDidChangeTextDocument((e) => updateDocDiagnostics(e.document))
  );

  for (const doc of vscode.workspace.textDocuments) updateDocDiagnostics(doc);
  refreshStatusBar();
}

function deactivate() {
  if (diagnosticCollection) diagnosticCollection.dispose();
  if (statusBarItem) statusBarItem.dispose();
}

module.exports = { activate, deactivate };
