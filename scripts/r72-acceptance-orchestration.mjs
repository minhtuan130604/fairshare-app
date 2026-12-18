import { spawnSync } from 'node:child_process';

export function runAcceptancePhases({ childEnv, adminKey, cwd = process.cwd(), runIntegration = true, runEdge = true, run = spawnSync, onOutput = () => {}, onPhase = () => {} }) {
  childEnv = { ...childEnv };
  delete childEnv.FAIRSHARE_R72_ADMIN_KEY;
  let integration = { status: 0, skipped: !runIntegration };
  if (runIntegration) {
    integration = run(process.execPath, ['scripts/r72-staging-integration.mjs'], { cwd, env: childEnv, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    onOutput(integration);
    onPhase('application-integration', integration.status === 0 ? 'PASS' : 'FAIL', integration.status === 0 ? '' : String(integration.status ?? integration.signal));
  }

  let edge = { status: 0, skipped: !runEdge };
  if (runEdge) {
    const edgeEnv = { ...childEnv, FAIRSHARE_R72_ADMIN_KEY: adminKey };
    edge = run(process.execPath, ['scripts/r72-edge-runtime.mjs'], { cwd, env: edgeEnv, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    onOutput(edge);
    onPhase('edge-runtime', edge.status === 0 ? 'PASS' : edge.status === 2 ? 'BLOCKED' : 'FAIL', edge.status === 0 ? '' : String(edge.status ?? edge.signal));
  }

  const browser = run(process.execPath, ['scripts/r72-browser-acceptance.mjs'], { cwd, env: childEnv, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  onOutput(browser);
  onPhase('browser-acceptance', browser.status === 0 ? 'PASS' : 'FAIL', browser.status === 0 ? '' : String(browser.status ?? browser.signal));

  return { integration, edge, browser, success: integration.status === 0 && edge.status === 0 && browser.status === 0 };
}
