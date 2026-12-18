import test from 'node:test';
import assert from 'node:assert/strict';
import { assertBrowserStaging, openLogin, navigateScreen, setLandingTheme } from './r72-browser-acceptance.mjs';

const validEnv = {
  VITE_SUPABASE_URL: 'https://cjdxcsmhswjywlxgzcwv.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  VITE_LEGACY_CAS_R22: 'true',
  VITE_FINANCIAL_SAVE_V2: 'false',
  VITE_FINANCIAL_EDIT_V2: 'false',
  VITE_FINANCIAL_AUTOSAVE_V2: 'false',
  VITE_FINANCIAL_PAYMENT_V2_PREVIEW: 'false',
  VITE_FINANCIAL_PAYMENT_V2_ACTIONS: 'false',
};
test('browser build guard only accepts staging, CAS on, V2 off and public key', () => {
  assert.doesNotThrow(() => assertBrowserStaging(validEnv));
  for (const change of [
    { VITE_SUPABASE_URL: 'https://rywxyndbvsruvmzyvqsj.supabase.co' },
    { VITE_LEGACY_CAS_R22: 'false' },
    { VITE_FINANCIAL_SAVE_V2: 'true' },
    { VITE_FINANCIAL_PAYMENT_V2_ACTIONS: undefined },
    { VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_test' },
  ]) assert.throws(() => assertBrowserStaging({ ...validEnv, ...change }));
});

function landingMock(mobile) {
  let expanded = false;
  let dark = true;
  const calls = [];
  const page = {
    locator(selector) {
      return {
        isVisible: async () => mobile,
        getAttribute: async () => String(expanded),
        evaluate: async () => dark,
        click: async () => {
          calls.push(selector);
          if (selector === '.landing-header-toggle') expanded = !expanded;
          if (selector === '.landing-header-login:visible' || selector === '.landing-header-theme:visible') assert.ok(!mobile || expanded);
          if (selector === '.landing-header-theme:visible') dark = !dark;
        },
        waitFor: async () => { calls.push('wait:' + selector); },
        locator: nested => ({ waitFor: async () => { calls.push('wait:' + nested); } }),
      };
    },
    waitForFunction: async (_fn, expected) => { assert.equal(dark, expected === 'dark'); },
  };
  return { page, calls };
}

test('mobile opens collapsed menu before theme and login; desktop does not click hidden toggle', async () => {
  for (const mobile of [true, false]) {
    const { page, calls } = landingMock(mobile);
    await setLandingTheme(page, 'light');
    await openLogin(page);
    const clicks = calls.filter(value => !value.startsWith('wait:'));
    assert.deepEqual(clicks, [...(mobile ? ['.landing-header-toggle'] : []), '.landing-header-theme:visible', '.landing-header-login:visible']);
    assert.ok(calls.includes('wait:input[autocomplete="current-password"]'));
  }
});

test('mobile reports navigates via History button and checks actual reports marker', async () => {
  const calls = [];
  const page = { locator: selector => ({
    getByRole: (role, options) => ({ click: async () => { assert.equal(role, 'button'); assert.ok(options.name.test('Lịch sử')); calls.push('click:' + selector); } }),
    click: async () => { calls.push('click:' + selector); },
    waitFor: async () => { calls.push('wait:' + selector); },
  }) };
  await navigateScreen(page, 'reports', 'mobile');
  assert.deepEqual(calls, ['click:.app-mobile-nav:visible', 'wait:.fs-history', 'click:.fs-history__reports:visible', 'wait:.analytics-v3']);
});
