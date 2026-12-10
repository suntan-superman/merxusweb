import { INACTIVITY_TIMEOUT, INACTIVITY_WARNING_BEFORE } from './authConstants.js';

export const ACTIVITY_STORAGE_KEY = 'merxus.auth.lastActivity.v1';

export function getInactivityState(lastActivityAt, now = Date.now()) {
  if (!Number.isFinite(lastActivityAt) || lastActivityAt > now + 60000) {
    return { phase: 'expired', deadline: now };
  }
  const elapsed = Math.max(0, now - lastActivityAt);
  const deadline = lastActivityAt + INACTIVITY_TIMEOUT;
  if (elapsed >= INACTIVITY_TIMEOUT) return { phase: 'expired', deadline };
  if (elapsed >= INACTIVITY_TIMEOUT - INACTIVITY_WARNING_BEFORE) {
    return { phase: 'warning', deadline };
  }
  return { phase: 'active', deadline };
}

export function readLastActivity(uid, storage) {
  try {
    const value = JSON.parse((storage || globalThis.localStorage)?.getItem(ACTIVITY_STORAGE_KEY) || 'null');
    return value?.uid === uid && Number.isFinite(value.at) && value.at > 0 ? value.at : null;
  } catch {
    return null;
  }
}

export function writeLastActivity(uid, at, storage) {
  try {
    (storage || globalThis.localStorage)?.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify({ uid, at }));
  } catch {
    // Browser storage may be unavailable; this tab still enforces its timer.
  }
}

export function clearLastActivity(uid, storage) {
  try {
    const store = storage || globalThis.localStorage;
    if (readLastActivity(uid, store)) store?.removeItem(ACTIVITY_STORAGE_KEY);
  } catch {
    // Clearing storage is best effort after Firebase signs out.
  }
}
