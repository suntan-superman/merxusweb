import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
const sessionStorage = new Map();
global.window = {
  localStorage: {
    getItem: (key) => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  },
  sessionStorage: {
    getItem: (key) => sessionStorage.get(key) || null,
    setItem: (key, value) => sessionStorage.set(key, value),
    removeItem: (key) => sessionStorage.delete(key),
  },
};

const {
  clearAutoLogoutEmail,
  clearRememberedLoginEmail,
  getAutoLogoutEmail,
  getRememberedLoginEmail,
  saveAutoLogoutEmail,
  saveRememberedLoginEmail,
} = await import('./loginPreferences.js');

test('remembered login email is normalized and can be cleared', () => {
  saveRememberedLoginEmail(' Support@Merxus.ai ');
  assert.equal(getRememberedLoginEmail(), 'support@merxus.ai');

  clearRememberedLoginEmail();
  assert.equal(getRememberedLoginEmail(), '');
});

test('auto logout keeps only the email in this browser tab', () => {
  saveAutoLogoutEmail(' Admin@Merxus.ai ');
  assert.equal(getAutoLogoutEmail(), 'admin@merxus.ai');
  assert.equal(getRememberedLoginEmail(), '');
  clearAutoLogoutEmail();
  assert.equal(getAutoLogoutEmail(), '');
});
