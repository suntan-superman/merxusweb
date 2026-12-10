import { useCallback, useEffect, useRef, useState } from 'react';
import { ACTIVITY_EVENTS, ENABLE_INACTIVITY_TIMEOUT, TOKEN_REFRESH_INTERVAL } from './authConstants';
import { ACTIVITY_STORAGE_KEY, getInactivityState, readLastActivity, writeLastActivity } from './inactivitySession';
import { auth } from '../firebase/config';

export function useInactivityTimer(user, onTimeout) {
  const [warningDeadline, setWarningDeadline] = useState(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const lastActivityRef = useRef(Date.now());
  const warningRef = useRef(false);
  const signingOutRef = useRef(false);
  const timeoutRef = useRef(onTimeout);

  useEffect(() => { timeoutRef.current = onTimeout; }, [onTimeout]);

  const expireSession = useCallback(() => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    Promise.resolve().then(() => timeoutRef.current()).catch((error) => {
      console.error('Inactivity sign-out failed:', error);
    }).finally(() => {
      if (auth.currentUser?.uid === user?.uid) signingOutRef.current = false;
    });
  }, [user?.uid]);

  const staySignedIn = useCallback(() => {
    if (!user?.uid || signingOutRef.current) return;
    const storedAt = readLastActivity(user.uid);
    if (storedAt && storedAt > lastActivityRef.current) lastActivityRef.current = storedAt;
    const state = getInactivityState(lastActivityRef.current);
    if (state.phase === 'expired') {
      expireSession();
      return;
    }
    const now = Date.now();
    lastActivityRef.current = now;
    writeLastActivity(user.uid, now);
    warningRef.current = false;
    setWarningDeadline(null);
    setSecondsRemaining(0);
  }, [user?.uid, expireSession]);

  useEffect(() => {
    if (!ENABLE_INACTIVITY_TIMEOUT || !user?.uid) {
      warningRef.current = false;
      setWarningDeadline(null);
      setSecondsRemaining(0);
      return undefined;
    }

    const uid = user.uid;
    signingOutRef.current = false;
    const stored = readLastActivity(uid);
    lastActivityRef.current = stored || Date.now();
    if (!stored) writeLastActivity(uid, lastActivityRef.current);

    const check = () => {
      if (signingOutRef.current) return;
      const storedAt = readLastActivity(uid);
      if (storedAt && storedAt > lastActivityRef.current) lastActivityRef.current = storedAt;
      const state = getInactivityState(lastActivityRef.current);
      if (state.phase === 'expired') {
        expireSession();
      } else if (state.phase === 'warning') {
        warningRef.current = true;
        setWarningDeadline(state.deadline);
        setSecondsRemaining(Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000)));
      } else if (warningRef.current) {
        warningRef.current = false;
        setWarningDeadline(null);
        setSecondsRemaining(0);
      }
    };

    const onActivity = (event) => {
      if (!event.isTrusted || document.visibilityState === 'hidden' || signingOutRef.current) return;
      if (getInactivityState(lastActivityRef.current).phase !== 'active') {
        check();
        return;
      }
      const now = Date.now();
      if (now - lastActivityRef.current < 10000) return;
      lastActivityRef.current = now;
      writeLastActivity(uid, now);
    };
    const onStorage = (event) => {
      if (event.key === ACTIVITY_STORAGE_KEY) check();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };

    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, onActivity, { passive: true }));
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(check, 1000);
    check();

    return () => {
      window.clearInterval(interval);
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, onActivity));
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user?.uid, expireSession]);

  return { warningDeadline, secondsRemaining, staySignedIn };
}

export function useTokenRefreshTimer(user, refreshFn, interval = TOKEN_REFRESH_INTERVAL) {
  const refreshRef = useRef(refreshFn);
  useEffect(() => { refreshRef.current = refreshFn; }, [refreshFn]);

  useEffect(() => {
    if (!user) return undefined;
    const timer = window.setInterval(async () => {
      if (!auth.currentUser) return;
      try {
        await refreshRef.current();
      } catch (error) {
        console.error('Periodic token refresh failed:', error);
      }
    }, interval);
    return () => window.clearInterval(timer);
  }, [user?.uid, interval]);
}
