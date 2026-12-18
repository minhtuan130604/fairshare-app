import test from 'node:test';
import assert from 'node:assert/strict';
import { runAcceptancePhases } from './r72-acceptance-orchestration.mjs';

test('runs edge and browser after integration and confines admin key to edge cleanup', () => {
  const calls = [];
  const phases = [];
  const run = (_command, args, options) => {
    calls.push({ args, env: options.env });
    return { status: 0, stdout: '', stderr: '' };
  };
  const result = runAcceptancePhases({
    childEnv: { FAIRSHARE_R72_EMAIL_A: 'a@example.test', FAIRSHARE_R72_PASSWORD_A: 'secret-a', FAIRSHARE_R72_EMAIL_B: 'b@example.test', FAIRSHARE_R72_PASSWORD_B: 'secret-b' },
    adminKey: 'staging-admin-key', run, onPhase: (...phase) => phases.push(phase),
  });

  assert.deepEqual(calls.map(call => call.args[0]), [
    'scripts/r72-staging-integration.mjs',
    'scripts/r72-edge-runtime.mjs',
    'scripts/r72-browser-acceptance.mjs',
  ]);
  assert.equal(calls[0].env.FAIRSHARE_R72_ADMIN_KEY, undefined);
  assert.equal(calls[1].env.FAIRSHARE_R72_ADMIN_KEY, 'staging-admin-key');
  assert.equal(calls[2].env.FAIRSHARE_R72_ADMIN_KEY, undefined);
  assert.deepEqual(phases.map(([name, status]) => [name, status]), [
    ['application-integration', 'PASS'], ['edge-runtime', 'PASS'], ['browser-acceptance', 'PASS'],
  ]);
  assert.equal(result.success, true);
});

test('targeted mode skips integration and still executes edge and browser', () => {
  const calls = [];
  const phases = [];
  const result = runAcceptancePhases({
    childEnv: {}, adminKey: 'staging-admin-key', runIntegration: false,
    run: (_command, args) => { calls.push(args[0]); return { status: 0, stdout: '', stderr: '' }; },
    onPhase: (...phase) => phases.push(phase),
  });
  assert.deepEqual(calls, ['scripts/r72-edge-runtime.mjs', 'scripts/r72-browser-acceptance.mjs']);
  assert.deepEqual(phases.map(([name]) => name), ['edge-runtime', 'browser-acceptance']);
  assert.equal(result.integration.skipped, true);
  assert.equal(result.success, true);
});

test('continues independent phases when integration fails', () => {
  const calls = [];
  const result = runAcceptancePhases({
    childEnv: {}, adminKey: 'staging-admin-key',
    run: (_command, args) => { calls.push(args[0]); return { status: args[0].includes('integration') ? 1 : 0, stdout: '', stderr: '' }; },
  });
  assert.deepEqual(calls, ['scripts/r72-staging-integration.mjs', 'scripts/r72-edge-runtime.mjs', 'scripts/r72-browser-acceptance.mjs']);
  assert.equal(result.success, false);
});

test('browser-only runs exactly browser without admin key and preserves failure status', () => {
  const calls = [];
  const phases = [];
  const result = runAcceptancePhases({
    childEnv: { FAIRSHARE_R72_EMAIL_A: 'a@example.test', FAIRSHARE_R72_ADMIN_KEY: 'must-not-leak' },
    adminKey: 'staging-admin-key', runIntegration: false, runEdge: false,
    run: (_command, args, options) => {
      calls.push(args[0]);
      assert.equal(options.env.FAIRSHARE_R72_ADMIN_KEY, undefined);
      return { status: 1 };
    },
    onPhase: (...phase) => phases.push(phase),
  });
  assert.deepEqual(calls, ['scripts/r72-browser-acceptance.mjs']);
  assert.equal(result.integration.skipped, true);
  assert.equal(result.edge.skipped, true);
  assert.deepEqual(phases.map(([name, status]) => [name, status]), [['browser-acceptance', 'FAIL']]);
  assert.equal(result.success, false);
});
