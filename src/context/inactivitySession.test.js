import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITY_STORAGE_KEY, clearLastActivity, getInactivityState, readLastActivity, writeLastActivity } from './inactivitySession.js';

const minute = 60 * 1000;

test('warns at 30 minutes and expires after another 30 minutes', () => {
  const started = 1000;
  assert.equal(getInactivityState(started, started + 29 * minute).phase, 'active');
  assert.deepEqual(getInactivityState(started, started + 30 * minute), { phase: 'warning', deadline: started + 60 * minute });
  assert.equal(getInactivityState(started, started + 59 * minute).phase, 'warning');
  assert.equal(getInactivityState(started, started + 60 * minute).phase, 'expired');
  assert.equal(getInactivityState(started + 60 * minute, started).phase, 'expired');
});

test('activity timestamps are scoped to the Firebase user and cleared on sign-out', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  writeLastActivity('user-a', 1000, storage);
  assert.equal(readLastActivity('user-a', storage), 1000);
  assert.equal(readLastActivity('user-b', storage), null);
  clearLastActivity('user-b', storage);
  assert.ok(values.has(ACTIVITY_STORAGE_KEY));
  clearLastActivity('user-a', storage);
  assert.equal(readLastActivity('user-a', storage), null);
});
