import { stripVTControlCharacters } from "node:util";
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const baseline = JSON.parse(readFileSync(new URL('./quality-baseline.json', import.meta.url), 'utf8'));
const strip = s => stripVTControlCharacters(s).replace(/\r/g, '');
const headings = /^(Unused files|Unused dependencies|Unused devDependencies|Unlisted dependencies|Unresolved imports|Unused exports|Unused exported types|Duplicate exports|Unused enum members|Unused class members|Unused namespace exports|Unused namespace types|Unused binaries|Configuration hints)\s*\((\d+)\)$/i;
function issues(output) {
  const result = {}; let section;
  for (const raw of strip(output).split('\n')) {
    const line = raw.trim(); if (!line) continue;
    const h = line.match(headings);
    if (h) { section = h[1].toLowerCase(); result[section] ??= []; continue; }
    if (/\(\d+\)$/.test(line) && !line.includes(':')) throw Error(`Unknown Knip section: ${line}`);
    if (!section) throw Error(`Unexpected Knip output: ${line}`);
    result[section].push(line.replace(/\\/g, '/'));
  }
  return result;
}
function parseLintJson(output) {
  const start = output.indexOf('{');
  if (start < 0) throw Error('Malformed Oxlint JSON output');
  let report;
  try { report = JSON.parse(output.slice(start)); } catch { throw Error('Malformed Oxlint JSON output'); }
  if (!report || !Array.isArray(report.diagnostics)) throw Error('Missing Oxlint diagnostics');
  let warnings = 0; let errors = 0;
  for (const diagnostic of report.diagnostics) {
    if (!diagnostic || (diagnostic.severity !== 'warning' && diagnostic.severity !== 'error')) throw Error('Invalid Oxlint diagnostic');
    if (diagnostic.severity === 'warning') warnings++; else errors++;
  }
  return { warnings, errors };
}
function keys(groups) {
  return new Set(Object.entries(groups).flatMap(([section, rows]) => rows.flatMap(row => {
    const i = row.indexOf(': ');
    return i < 0 ? [`${section.toLowerCase()}|${row}`] : row.slice(i+2).split(',').map(s => `${section.toLowerCase()}|${row.slice(0,i)}|${s.trim()}`);
  })));
}
function newIssues(groups) { const known = keys(baseline.knip); return [...keys(groups)].filter(x => !known.has(x)); }
function forbidden(path) {
  return /(?:^|\/)(?:node_modules|dist|dist-ssr|coverage|\.quality-reports|\.fairshare-patches|\.fairshare-backups|\.fairshare-patch-backups|\.codex|backup-[^/]+)(?:\/|$)/i.test(path)
    || /(?:^|\/)\.env(?:\.[^/]+)?$/i.test(path) && !/(?:^|\/)\.env\.example$/i.test(path)
    || /\.(?:zip|bak|log|tsbuildinfo)$/i.test(path) || /(?:_backup\.[jt]sx?|\.accidental-backup\.)/i.test(path);
}
if (process.argv.includes('--self-test')) {
  assert.equal(newIssues(issues('Unused files (1)\nsrc/tools/p06QrStage.ts')).length,0);
  assert.equal(newIssues(issues('Unused files (1)\nsrc/new.ts')).length,1);
  assert.equal(newIssues(issues('Unused dependencies (1)\npackage.json: new-package')).length,1);
  assert.equal(newIssues(issues('Unused exports (1)\nsrc/store/useBillStore.ts: USER_SELF_ID')).length,0);
  assert.throws(()=>issues('unexpected error'));
  assert.deepEqual(parseLintJson('{"diagnostics":[{"severity":"warning"},{"severity":"error"}]}'), { warnings: 1, errors: 1 });
  assert.throws(() => parseLintJson('{"diagnostics":null}'));
  for (const p of ['.env.local','src/backup-foo/a.ts','x.zip','dist/x.js']) assert(forbidden(p));
  for (const p of ['.env.example','supabase/baseline/a.sql','src/tools/p06QrStage.ts']) assert(!forbidden(p));
  console.log('QUALITY GUARD SELF-TEST PASS'); process.exit(0);
}
// Invoke npm CLI with Node directly when launched from npm; avoid cmd.exe quoting on Windows.
const env = {...process.env, NO_COLOR:'1', FORCE_COLOR:'0', npm_config_fetch_retries:'0', npm_config_fetch_timeout:'60000', npm_config_audit:'false', npm_config_fund:'false'};
const npmCli = process.env.npm_execpath;
const options = {encoding:'utf8',env,timeout:180000,maxBuffer:32*1024*1024};
function run(cmd,args,allowed=[0]) {
  if (cmd === 'npm' && process.platform === 'win32' && !npmCli) throw Error('Run this guard via npm run check:quality');
  const r = cmd === 'npm' && npmCli
    ? spawnSync(process.execPath,[npmCli,...args],options)
    : spawnSync(cmd,args,options);
  if(r.error || !allowed.includes(r.status)) throw Error(`${cmd} failed (${r.status}): ${r.error ?? ''}\n${r.stdout ?? ''}\n${r.stderr ?? ''}`);
  return {out:strip(r.stdout??''),err:strip(r.stderr??''),status:r.status};
}
const temp = mkdtempSync(join(tmpdir(),'fairshare-quality-'));
try {
  const paths=run('git',['ls-files','-z']).out.split('\0').filter(Boolean);
  const bad=paths.filter(forbidden); if(bad.length) throw Error('Forbidden tracked artifacts:\n'+bad.join('\n'));
  const lint=run('npm',['run','lint','--','--format','json']); const counts=parseLintJson(lint.out);
  if(counts.errors!==0 || counts.warnings>baseline.lintWarnings) throw Error('Lint baseline exceeded:\n'+JSON.stringify(counts));
  console.log(`Lint: ${counts.warnings} warnings / ${baseline.lintWarnings} maximum; ${counts.errors} errors`);
  const k=run('npm',['exec','--yes','--package=knip@5.46.0','--package=typescript@5.9.3','--','knip','--config','knip.json','--reporter','compact'],[0,1]);
  const parsed=issues(k.out); if(k.status===1 && !Object.keys(parsed).length) throw Error('Knip failed without issue report: '+k.err);
  const fresh=newIssues(parsed); if(fresh.length) throw Error('New Knip findings:\n'+fresh.join('\n'));
  console.log('Knip: no findings outside reviewed baseline');
  const jobs={production:['--format','typescript,tsx','--ignore','**/*.test.ts,**/*.test.tsx,**/*.spec.ts,**/*.spec.tsx,**/__snapshots__/**'],tests:['--format','typescript,tsx','--pattern','**/*.{test,spec}.{ts,tsx}'],css:['--format','css']};
  for(const [name,args] of Object.entries(jobs)) {
    const dir=join(temp,name);
    run('npm',['exec','--yes','--package=jscpd@4.0.5','--','jscpd','src',...args,'--min-lines','5','--min-tokens','50','--reporters','json','--output',dir]);
    const s=JSON.parse(readFileSync(join(dir,'jscpd-report.json'),'utf8')).statistics.total;
    const b=baseline.duplication[name];
    if(!Number.isFinite(s.clones)||!Number.isFinite(s.duplicatedLines)||!Number.isFinite(s.sources)||s.sources<1||s.clones>b.clones||s.duplicatedLines>b.duplicatedLines) throw Error(`Duplication regression ${name}: ${JSON.stringify(s)}; baseline ${JSON.stringify(b)}`);
    console.log(`${name}: ${s.clones} clones, ${s.duplicatedLines} duplicated lines, ${s.percentage}%`);
  }
  console.log('REPOSITORY QUALITY PASS');
} finally { rmSync(temp,{recursive:true,force:true}); }
