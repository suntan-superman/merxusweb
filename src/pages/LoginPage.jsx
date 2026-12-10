import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
import { signInWithEmailAndPassword, signInWithCustomToken, sendPasswordResetEmail, confirmPasswordReset, verifyPasswordResetCode, OAuthProvider, signInWithRedirect, getRedirectResult, signOut as firebaseSignOut } from 'firebase/auth';
import { auth } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import { resendInvitationEmail } from '../api/voice';
import apiClient from '../api/client';
import { getEmailSignInMethods, getSignInMethodInfo } from '../utils/authProviders';
import { getPostLoginPath, hasMerxusTenantClaims, isSupportConsoleAccount } from '../utils/accountRouting';
import { clearAutoLogoutEmail, clearRememberedLoginEmail, getAutoLogoutEmail, getRememberedLoginEmail, saveRememberedLoginEmail } from '../utils/loginPreferences';
import { sendLoginOtp, verifyLoginOtp } from '../api/otp';
import { writeLastActivity } from '../context/inactivitySession';

export default function LoginPage() {
  const [email, setEmail] = useState(() => getAutoLogoutEmail() || getRememberedLoginEmail());
  const [rememberEmail, setRememberEmail] = useState(() => Boolean(getRememberedLoginEmail()));
  const [password, setPassword] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpMessage, setOtpMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [showResetForm, setShowResetForm] = useState(false);
  const [showPasswordSetup, setShowPasswordSetup] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSetupEmail, setPasswordSetupEmail] = useState('');
  const [resendingEmail, setResendingEmail] = useState(false);
  const [resendEmailMessage, setResendEmailMessage] = useState(null);
  const [providerHint, setProviderHint] = useState('');
  const [resetProviderHint, setResetProviderHint] = useState('');
  const [isAppleOnly, setIsAppleOnly] = useState(false);
  const [showAccountNotFoundCard, setShowAccountNotFoundCard] = useState(false);
  const [accountNotFoundEmail, setAccountNotFoundEmail] = useState('');
  const [accountNotFoundProvider, setAccountNotFoundProvider] = useState('email');
  const [accountNotFoundCountdown, setAccountNotFoundCountdown] = useState(3);
  const lastProviderCheckRef = useRef('');
  const appliedPrefillRef = useRef('');
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, userClaims, needsOnboarding, loading: authLoading } = useAuth();
  
  const invited = searchParams.get('fromInvite') === 'true';
  const oobCode = searchParams.get('oobCode');
  const mode = searchParams.get('mode');
  const officeId = searchParams.get('officeId');
  const restaurantId = searchParams.get('restaurantId');
  const agentId = searchParams.get('agentId');
  const returnToFromQuery = searchParams.get('returnTo');
  const locationState = location.state;
  const returnToPath = locationState?.returnTo || returnToFromQuery || null;
  const onboardingType = locationState?.tenantType || searchParams.get('type') || '';
  const onboardingSource = locationState?.source || searchParams.get('source') || null;
  const signupParams = new URLSearchParams();
  if (onboardingType) {
    signupParams.set('type', onboardingType);
    if (onboardingType === 'voice') {
      signupParams.set('plan', 'basic');
    }
  }
  if (returnToPath) {
    signupParams.set('returnTo', returnToPath);
  }
  if (onboardingSource) {
    signupParams.set('source', onboardingSource);
  }
  const signupPath = signupParams.toString() ? `/onboarding?${signupParams.toString()}` : '/onboarding';
  const successMessage = locationState?.message;
  const prefillEmail = locationState?.email || passwordSetupEmail;
  const invitationLink = locationState?.invitationLink;

  const buildLoginActionUrl = (extraParams = {}) => {
    const url = new URL('/login', window.location.origin);
    if (returnToPath) url.searchParams.set('returnTo', returnToPath);
    if (onboardingType) url.searchParams.set('type', onboardingType);
    if (onboardingSource) url.searchParams.set('source', onboardingSource);
    if (agentId) url.searchParams.set('agentId', agentId);
    if (officeId) url.searchParams.set('officeId', officeId);
    if (restaurantId) url.searchParams.set('restaurantId', restaurantId);
    Object.entries(extraParams || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, value);
      }
    });
    return url.toString();
  };

  const updateProviderHint = async (nextEmail, { force = false } = {}) => {
    const trimmed = (nextEmail || '').trim().toLowerCase();

    if (!trimmed) {
      lastProviderCheckRef.current = '';
      setProviderHint('');
      setIsAppleOnly(false);
      return;
    }

    if (!force && lastProviderCheckRef.current === trimmed) {
      return;
    }

    lastProviderCheckRef.current = trimmed;

    const methods = await getEmailSignInMethods(trimmed);
    const methodInfo = getSignInMethodInfo(methods);

    if (methodInfo.hasProvider && !methodInfo.hasPassword) {
      const message = methodInfo.isAppleOnly
        ? 'This email uses Apple Sign-In. Use the Apple button below to continue.'
        : `This email uses ${methodInfo.providerLabel}. Please sign in using that provider.`;
      setProviderHint(message);
      setIsAppleOnly(methodInfo.isAppleOnly);
      return;
    }

    setProviderHint('');
    setIsAppleOnly(false);
  };

  const redirectToOnboarding = (nextEmail = '') => {
    const onboardingParams = new URLSearchParams(signupParams);
    if (nextEmail) {
      onboardingParams.set('email', nextEmail);
    }
    const nextPath = onboardingParams.toString() ? `/onboarding?${onboardingParams.toString()}` : '/onboarding';
    navigate(nextPath);
  };

  const showAccountNotFoundPrompt = (nextEmail = '', provider = 'email') => {
    const normalized = (nextEmail || '').trim().toLowerCase();
    setError('');
    setProviderHint('');
    setResetProviderHint('');
    setIsAppleOnly(false);
    setAccountNotFoundEmail(normalized);
    setAccountNotFoundProvider(provider);
    setAccountNotFoundCountdown(3);
    setShowAccountNotFoundCard(true);
  };

  const dismissAccountNotFoundPrompt = () => {
    setShowAccountNotFoundCard(false);
  };

  const startOnboardingFromNotFound = () => {
    const targetEmail = (accountNotFoundEmail || email || '').trim().toLowerCase();
    setShowAccountNotFoundCard(false);
    redirectToOnboarding(targetEmail);
  };

  useEffect(() => {
    let isMounted = true;

    const handleRedirectResult = async () => {
      try {
        const result = await getRedirectResult(auth);
        if (result?.user) {
          const tokenResult = await result.user.getIdTokenResult(true);
          const claims = tokenResult?.claims || {};

          if (isSupportConsoleAccount(claims)) {
            if (!isMounted) return;
            navigate('/unsupported-account?reason=support-console', { replace: true });
            setLoading(false);
            return;
          }

          if (!hasMerxusTenantClaims(claims)) {
            const unauthorizedEmail = (result.user.email || '').trim().toLowerCase();
            await firebaseSignOut(auth);
            if (!isMounted) return;
            showAccountNotFoundPrompt(unauthorizedEmail, 'apple');
            setLoading(false);
            return;
          }

          await result.user.getIdToken(true);
          writeLastActivity(result.user.uid, Date.now());
        }
      } catch (err) {
        if (!isMounted) return;
        console.error('Apple redirect error:', err);
        setError('Apple Sign-In failed. Please try again.');
      }
    };

    handleRedirectResult();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!showAccountNotFoundCard) return undefined;

    if (accountNotFoundCountdown <= 0) {
      startOnboardingFromNotFound();
      return undefined;
    }

    const timer = setTimeout(() => {
      setAccountNotFoundCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [showAccountNotFoundCard, accountNotFoundCountdown]);
  
  // Check if this is a password reset link from invitation
  useEffect(() => {
    if (oobCode && mode === 'resetPassword') {
      // Always show the password setup form immediately to avoid extra clicks
      setShowPasswordSetup(true);
      // If the email was already in state (e.g., passed via link), keep it visible while verifying
      if (prefillEmail && !passwordSetupEmail) {
        setPasswordSetupEmail(prefillEmail);
      }

      // Verify the code and get the email
      verifyPasswordResetCode(auth, oobCode)
        .then((email) => {
          setPasswordSetupEmail(email);
          setShowPasswordSetup(true);
          setEmail(email); // Pre-fill email
        })
        .catch((err) => {
          console.error('Error verifying password reset code:', err);
          setError('Invalid or expired password reset link. Please request a new one.');
        });
    }
  }, [oobCode, mode]);

  // Redirect if already logged in
  useEffect(() => {
    // Wait for auth to finish loading and user to be available
    if (!authLoading && user) {
      if (needsOnboarding) {
        const onboardingParams = new URLSearchParams();
        onboardingParams.set('type', onboardingType || 'restaurant');
        if (returnToPath) {
          onboardingParams.set('returnTo', returnToPath);
        }
        navigate(`/onboarding-wizard?${onboardingParams.toString()}`, { replace: true });
        return;
      }
      // Wait a moment for userClaims to load after login
      const timer = setTimeout(() => {
        if (userClaims) {
          if (isSupportConsoleAccount(userClaims)) {
            navigate('/unsupported-account?reason=support-console', { replace: true });
            return;
          }

          if (userClaims.activationRequired === true) {
            navigate('/tenant-activation', { replace: true });
            return;
          }

          if (returnToPath && hasMerxusTenantClaims(userClaims)) {
            navigate(returnToPath, { replace: true });
            return;
          }

          const nextPath = getPostLoginPath(userClaims);
          navigate(nextPath || '/unsupported-account?reason=no-tenant', { replace: true });
        } else {
          console.warn('User logged in but custom claims not yet loaded. Holding on login until claims resolve.');
        }
      }, 500); // Small delay to allow claims to load

      return () => clearTimeout(timer);
    }
  }, [user, userClaims, authLoading, navigate, needsOnboarding, returnToPath, agentId, officeId, restaurantId]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const normalizedEmail = (email || '').trim().toLowerCase();
      const methods = await getEmailSignInMethods(normalizedEmail);
      const methodInfo = getSignInMethodInfo(methods);

      if (methodInfo.hasProvider && !methodInfo.hasPassword) {
        const message = methodInfo.isAppleOnly
          ? 'This email is linked to Apple Sign-In. Please use Apple to sign in.'
          : `This email is linked to ${methodInfo.providerLabel}. Please sign in using that provider.`;
        setProviderHint(message);
        setIsAppleOnly(methodInfo.isAppleOnly);
        setError(message);
        setLoading(false);
        return;
      }

      // With Firebase email-enumeration protection, this check can return no methods
      // for valid accounts. Attempt sign-in regardless.
      const userCredential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
      writeLastActivity(userCredential.user.uid, Date.now());
      clearAutoLogoutEmail();
      if (rememberEmail) {
        saveRememberedLoginEmail(normalizedEmail);
      } else {
        clearRememberedLoginEmail();
      }
      // Force token refresh to get latest claims
      await userCredential.user.getIdToken(true);
      // Navigation will be handled by useEffect once userClaims are loaded
    } catch (err) {
      console.error('Login error:', err);
      if (typeof window !== 'undefined') {
        window.__MERXUS_AUTH_LAST_ERROR__ = {
          code: err?.code || '',
          message: err?.message || String(err),
          email: (email || '').trim().toLowerCase(),
          timestamp: new Date().toISOString(),
        };
      }
      if (err.code === 'auth/user-not-found') {
        setLoading(false);
        showAccountNotFoundPrompt((email || '').trim().toLowerCase(), 'email');
        return;
      }
      setError(getErrorMessage(err.code));
      setLoading(false);
    }
  };

  const handleSendLoginOtp = async () => {
    const normalizedEmail = (email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Enter your email address first.');
      return;
    }
    setError('');
    setOtpMessage('');
    setLoading(true);
    try {
      await sendLoginOtp({ email: normalizedEmail });
      setOtpRequested(true);
      setOtpCode('');
      setOtpMessage('If this email has a Merxus account, a sign-in code has been sent. The code expires in 10 minutes.');
    } catch (err) {
      setError(err?.response?.status === 429
        ? 'Please wait before requesting another code.'
        : 'Could not send a sign-in code right now. You can still use your password.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyLoginOtp = async () => {
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('Enter the six-digit code from your email.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const normalizedEmail = (email || '').trim().toLowerCase();
      const result = await verifyLoginOtp({ email: normalizedEmail, code: otpCode.trim() });
      if (!result?.customToken) throw new Error('Missing sign-in token');
      const credential = await signInWithCustomToken(auth, result.customToken);
      writeLastActivity(credential.user.uid, Date.now());
      clearAutoLogoutEmail();
      if (rememberEmail) saveRememberedLoginEmail(normalizedEmail);
      else clearRememberedLoginEmail();
      await credential.user.getIdToken(true);
      setOtpCode('');
      setOtpMessage('');
    } catch {
      setError('That code could not be used. Check it or request a new one.');
    } finally {
      setLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    setError('');
    setLoading(true);

    try {
      const provider = new OAuthProvider('apple.com');
      provider.addScope('email');
      provider.addScope('name');
      await signInWithRedirect(auth, provider);
    } catch (err) {
      console.error('Apple Sign-In error:', err);
      setError(getErrorMessage(err.code) || 'Apple Sign-In failed');
      setLoading(false);
    }
  };

  const handlePasswordReset = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const normalizedEmail = (email || '').trim().toLowerCase();
      if (!normalizedEmail) {
        setError('Email address is required');
        setLoading(false);
        return;
      }

      const emailCheckResponse = await apiClient.post('/auth/check-email', {
        email: normalizedEmail,
      });
      const emailCheck = emailCheckResponse?.data || {};

      if (!emailCheck.exists) {
        setError('No account found with this email address.');
        setLoading(false);
        return;
      }

      const methods = await getEmailSignInMethods(normalizedEmail);
      const methodInfo = getSignInMethodInfo(methods);
      const isAppleOnly =
        emailCheck.provider === 'apple' ||
        (methodInfo.hasProvider && !methodInfo.hasPassword && methodInfo.isAppleOnly);
      if (methodInfo.hasProvider && !methodInfo.hasPassword) {
        const message = methodInfo.isAppleOnly
          ? 'This email is linked to Apple Sign-In. Password reset isn’t available.'
          : `This email is linked to ${methodInfo.providerLabel}. Password reset isn’t available.`;
        setProviderHint(message);
        setResetProviderHint(message);
        setIsAppleOnly(methodInfo.isAppleOnly);
        setError(message);
        setLoading(false);
        return;
      }
      if (isAppleOnly) {
        const message = 'This email is linked to Apple Sign-In. Password reset isn’t available.';
        setProviderHint(message);
        setResetProviderHint(message);
        setIsAppleOnly(true);
        setError(message);
        setLoading(false);
        return;
      }

      await sendPasswordResetEmail(auth, normalizedEmail, {
        url: buildLoginActionUrl(),
        handleCodeInApp: true,
      });
      setEmail(normalizedEmail);
      setResetEmailSent(true);
      setLoading(false);
    } catch (err) {
      console.error('Password reset error:', err);
      setError(getErrorMessage(err.code));
      setLoading(false);
    }
  };

  const handleResendInvitationEmail = async () => {
    // Use the email that the user sees in the form (could be typed or pre-filled)
    const emailToResend = (email || prefillEmail || '').trim().toLowerCase();
    
    if (!emailToResend) {
      setError('Email address is required to resend invitation');
      return;
    }

    setResendingEmail(true);
    setResendEmailMessage(null);
    setError('');

    try {
      const result = await resendInvitationEmail(emailToResend);
      if (result.emailSent) {
        setResendEmailMessage({
          type: 'success',
          text: result.message || 'Invitation email has been resent successfully.',
          link: null,
        });
        return;
      }

      // SendGrid didn't work, try Firebase Auth as backup.
      try {
        await sendPasswordResetEmail(auth, emailToResend, {
          url: buildLoginActionUrl(),
          handleCodeInApp: true,
        });
        setResendEmailMessage({
          type: 'success',
          text: 'Invitation email has been resent via Firebase Auth.',
          link: null,
        });
      } catch (firebaseError) {
        console.error('Firebase Auth fallback failed:', firebaseError);
        const backendLink = result?.invitationLink || null;
        setResendEmailMessage({
          type: 'error',
          text: backendLink
            ? 'Automatic email delivery failed. Use the direct setup link below.'
            : 'Automatic email delivery failed. Please verify email settings and try again.',
          link: backendLink,
        });
      }
    } catch (err) {
      console.error('Error resending invitation email:', err);
      setResendEmailMessage({
        type: 'error',
        text: err.message || 'Failed to resend invitation email. Please try again.',
      });
    } finally {
      setResendingEmail(false);
    }
  };

  const handlePasswordSetup = async (e) => {
    e.preventDefault();
    setError('');

    // Validate passwords match
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    // Validate password strength
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }

    if (!oobCode) {
      setError('Invalid password reset link');
      return;
    }

    setLoading(true);

    try {
      // Confirm password reset with the code
      await confirmPasswordReset(auth, oobCode, newPassword);
      
      // Password set successfully - now sign them in
      await signInWithEmailAndPassword(auth, passwordSetupEmail, newPassword);
      
      // Force token refresh to get latest claims
      const currentUser = auth.currentUser;
      if (currentUser) {
        await currentUser.getIdToken(true);
      }
      
      // Navigate immediately to intended destination to avoid manual tab juggling
      const fallbackOnboarding = `/onboarding-wizard?type=${encodeURIComponent(onboardingType)}`;
      const target = returnToPath || fallbackOnboarding;
      navigate(target, { replace: true });
      setShowPasswordSetup(false);
      setLoading(false);
      return;
    } catch (err) {
      console.error('Password setup error:', err);
      setError(getErrorMessage(err.code));
      setLoading(false);
    }
  };

  const getErrorMessage = (code) => {
    switch (code) {
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Invalid email or password';
      case 'auth/too-many-requests':
        return 'Too many failed attempts. Please try again later.';
      case 'auth/invalid-email':
        return 'Invalid email address';
      case 'auth/user-disabled':
        return 'This account has been disabled';
      case 'auth/network-request-failed':
        return 'Network error while contacting Firebase Auth. Please check connectivity and try again.';
      default:
        return 'An error occurred. Please try again.';
    }
  };

  // Pre-fill email if provided (must be before early returns per Rules of Hooks)
  useEffect(() => {
    if (prefillEmail && appliedPrefillRef.current !== prefillEmail && !showPasswordSetup) {
      appliedPrefillRef.current = prefillEmail;
      setEmail(prefillEmail);
      updateProviderHint(prefillEmail, { force: true });
    }
  }, [prefillEmail, showPasswordSetup]);

  // Show loading while checking auth state or redirecting
  if (authLoading || (user && !userClaims)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-primary-50 dark:bg-slate-950">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-slate-300">Loading...</p>
        </div>
      </div>
    );
  }

  if (user && userClaims) {
    return null; // Will redirect via useEffect
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden bg-gradient-to-br from-primary-50 via-white to-emerald-50 px-4 py-12 dark:from-slate-950 dark:via-slate-900 dark:to-slate-800 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-300/40 blur-3xl dark:bg-emerald-900/30" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-primary-300/35 blur-3xl dark:bg-primary-900/35" />
        <div className="absolute left-1/2 top-1/3 h-56 w-56 -translate-x-1/2 rounded-full bg-sky-300/30 blur-[90px] dark:bg-sky-900/25" />
      </div>
      <div className="max-w-md w-full space-y-8">
        <div>
          <h2 className="mt-6 text-center text-4xl font-bold text-gray-900 dark:text-slate-100">
            Sign in to Merxus
          </h2>
          <p className="mt-2 text-center text-sm text-gray-600 dark:text-slate-300">
            Sign in to access your portal
          </p>
        </div>

        <div className="rounded-lg bg-white p-8 shadow-md dark:bg-slate-900 dark:ring-1 dark:ring-slate-700">
          {showAccountNotFoundCard && (
            <div className="relative mb-6 overflow-hidden rounded-2xl border border-white/70 bg-white/45 px-5 py-5 shadow-[0_18px_45px_-24px_rgba(16,185,129,0.7)] backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/70">
              <div className="pointer-events-none absolute -right-7 -top-8 h-24 w-24 rounded-full bg-emerald-300/50 blur-2xl" />
              <div className="pointer-events-none absolute -left-8 -bottom-8 h-28 w-28 rounded-full bg-primary-300/45 blur-2xl" />

              <h3 className="relative text-lg font-semibold text-gray-900 dark:text-slate-100">Account Not Found</h3>
              <p className="relative mt-2 text-sm text-gray-700 dark:text-slate-300">
                We couldn&apos;t find an authorized {accountNotFoundProvider === 'apple' ? 'Apple Sign-In' : 'email'} account for:
              </p>
              <p className="relative mt-1 break-all text-sm font-semibold text-primary-800">
                {accountNotFoundEmail || (email || '').trim().toLowerCase() || 'No email provided'}
              </p>
              <p className="relative mt-3 text-xs font-medium text-gray-600 dark:text-slate-400">
                Redirecting to onboarding in {accountNotFoundCountdown}s...
              </p>

              <div className="relative mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={startOnboardingFromNotFound}
                  className="inline-flex items-center justify-center rounded-md bg-primary-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-700"
                >
                  Start Onboarding Now
                </button>
                <button
                  type="button"
                  onClick={dismissAccountNotFoundPrompt}
                  className="inline-flex items-center justify-center rounded-md border border-gray-300 bg-white/70 px-4 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Stay on Login
                </button>
              </div>
            </div>
          )}

          {successMessage && !showPasswordSetup && (
            <div className="mb-6 rounded-md bg-green-50 border-2 border-green-300 px-6 py-4 text-sm text-green-800">
              <div className="flex items-start">
                <div className="flex-shrink-0">
                  <svg className="h-5 w-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                </div>
                <div className="ml-3 flex-1">
                  <p className="font-semibold text-base mb-2">Account Created Successfully!</p>
                  <p className="mb-2">{successMessage}</p>
                  
                  {/* DEV ONLY: Uncomment to show direct invitation link for debugging
                  {invitationLink && import.meta.env.DEV ? (
                    <div className="mt-3 p-3 bg-white rounded border border-green-200">
                      <p className="font-semibold text-sm mb-2">🔗 Password Setup Link (Dev Only):</p>
                      <p className="text-xs text-gray-600 mb-2">Click the link below to set your password:</p>
                      <a 
                        href={invitationLink}
                        className="block text-xs text-primary-600 hover:text-primary-700 break-all underline mb-2"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {invitationLink}
                      </a>
                      <button
                        onClick={() => window.location.href = invitationLink}
                        className="btn-primary text-sm py-2 px-4 w-full"
                      >
                        Open Password Setup Link
                      </button>
                    </div>
                  ) : (
                  */}
                    <div className="mt-3 p-3 bg-white rounded border border-green-200">
                      <p className="font-semibold text-sm mb-1">📧 Next Steps:</p>
                      <ol className="list-decimal list-inside space-y-1 text-xs">
                        <li>Check your email inbox (and spam folder) for the invitation email</li>
                        <li>Click the "Set Up Your Account" link in the email</li>
                        <li>You'll be brought back here to set your password</li>
                        <li>Once your password is set, you'll be automatically signed in</li>
                      </ol>
                    </div>
                  
                  {prefillEmail && (
                    <div className="mt-3">
                      <p className="text-xs text-green-700 mb-2">
                        Account email: <strong>{prefillEmail}</strong>
                      </p>
                      <button
                        type="button"
                        onClick={handleResendInvitationEmail}
                        disabled={resendingEmail}
                        className="text-xs text-primary-600 hover:text-primary-700 underline disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {resendingEmail ? 'Sending...' : '📧 Resend Invitation Email'}
                      </button>
                    </div>
                  )}
                  
                  {resendEmailMessage && (
                    <div className={`mt-3 p-3 rounded border ${
                      resendEmailMessage.type === 'success' 
                        ? 'bg-green-50 border-green-200 text-green-800' 
                        : 'bg-red-50 border-red-200 text-red-800'
                    }`}>
                      <p className="text-xs font-semibold mb-1">
                        {resendEmailMessage.type === 'success' ? '✓' : '✗'} {resendEmailMessage.text}
                      </p>
                      {resendEmailMessage.link && (
                        <div className="mt-2">
                          <p className="text-xs text-gray-600 mb-1">Direct link:</p>
                          <a 
                            href={resendEmailMessage.link} 
                            className="text-xs text-primary-600 hover:text-primary-700 break-all underline"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {resendEmailMessage.link}
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          
          {showPasswordSetup ? (
            <div className="space-y-4">
              <div className="mb-4 rounded-md bg-primary-50 border border-primary-200 px-4 py-3 text-sm text-primary-800">
                <p className="font-semibold mb-1">Welcome to Merxus!</p>
                <p>Please set a password for your account to continue.</p>
              </div>
              
              <form onSubmit={handlePasswordSetup} className="space-y-4">
                <div>
                  <label htmlFor="setup-email" className="mb-2 block text-sm font-medium text-gray-700 dark:text-slate-300">
                    Email address
                  </label>
                  <input
                    id="setup-email"
                    type="email"
                    value={passwordSetupEmail}
                    disabled
                    className="input-field bg-gray-50 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label htmlFor="new-password" className="mb-2 block text-sm font-medium text-gray-700 dark:text-slate-300">
                    New Password
                  </label>
                  <input
                    id="new-password"
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="input-field"
                    placeholder="Enter your new password"
                    minLength={6}
                  />
                  <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Must be at least 6 characters</p>
                </div>

                <div>
                  <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium text-gray-700 dark:text-slate-300">
                    Confirm Password
                  </label>
                  <input
                    id="confirm-password"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="input-field"
                    placeholder="Confirm your new password"
                    minLength={6}
                  />
                </div>

                {error && (
                  <div className="rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !newPassword || !confirmPassword}
                  className="btn-primary w-full"
                >
                  {loading ? 'Setting Password...' : 'Set Password & Sign In'}
                </button>
              </form>
            </div>
          ) : invited && !showResetForm ? (
            <div className="mb-4 rounded-md bg-primary-50 border border-primary-200 px-4 py-3 text-sm text-primary-800">
              <p className="font-semibold mb-1">Welcome to Merxus!</p>
              <p>Your account has been set up. Please set your password using "Forgot Password" below, then sign in.</p>
            </div>
          ) : null}
          {error && (
            <div className="mb-4 rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {resetEmailSent ? (
            <div className="text-center">
              <div className="mb-4 rounded-md bg-primary-50 border border-primary-200 px-4 py-3 text-sm text-primary-700">
                Password reset email sent! Check your inbox.
              </div>
              <button
                onClick={() => {
                  setResetEmailSent(false);
                  setShowResetForm(false);
                }}
                className="text-primary-600 hover:text-primary-500 text-sm"
              >
                Back to login
              </button>
            </div>
          ) : showResetForm ? (
            <form onSubmit={handlePasswordReset} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="mb-2 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Email address
                </label>
                <input
                  id="reset-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setOtpRequested(false);
                    setOtpCode('');
                    setOtpMessage('');
                    setResetProviderHint('');
                  }}
                  className="input-field"
                  placeholder="Enter your email"
                />
                {resetProviderHint ? (
                  <p className="mt-2 text-xs text-amber-700">
                    {resetProviderHint}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setShowResetForm(false);
                    setError('');
                  }}
                  className="text-sm text-gray-600 hover:text-gray-500 dark:text-slate-300 dark:hover:text-slate-200"
                >
                  Back to login
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full"
              >
                {loading ? 'Sending...' : 'Send Reset Link'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              {successMessage && (
                <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded text-sm text-blue-800">
                  <p className="font-semibold">⚠️ Can't sign in yet?</p>
                  <p className="mt-1">If you just created an account, you need to set your password first. Check your email for the invitation link with "Set Up Your Account" button.</p>
                </div>
              )}
              <div>
                <label htmlFor="email" className="mb-2 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Email address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setProviderHint('');
                    setIsAppleOnly(false);
                    setShowAccountNotFoundCard(false);
                  }}
                  onBlur={(e) => updateProviderHint(e.target.value)}
                  className="input-field"
                  placeholder="Enter your email"
                />
                {providerHint ? (
                  <p className="mt-2 text-xs text-amber-700">
                    {providerHint}
                  </p>
                ) : null}
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={isAppleOnly}
                    className={`input-field pr-10${isAppleOnly ? ' bg-gray-50 text-gray-400' : ''}`}
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 focus:outline-none dark:text-slate-400 dark:hover:text-slate-200"
                    tabIndex={-1}
                    disabled={isAppleOnly}
                  >
                    {showPassword ? (
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                      </svg>
                    ) : (
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <label htmlFor="remember-email" className="flex cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-slate-300">
                  <input
                    id="remember-email"
                    type="checkbox"
                    checked={rememberEmail}
                    onChange={(event) => {
                      const shouldRemember = event.target.checked;
                      setRememberEmail(shouldRemember);
                      if (!shouldRemember) {
                        clearRememberedLoginEmail();
                        clearAutoLogoutEmail();
                      }
                    }}
                    className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-slate-600 dark:bg-slate-800"
                  />
                  <span>Remember email</span>
                </label>
                {isAppleOnly ? (
                  <span className="text-xs text-gray-500 dark:text-slate-400">
                    Password reset isn’t available for Apple Sign-In.
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShowResetForm(true);
                      setError('');
                    }}
                    className="text-sm text-primary-600 hover:text-primary-500"
                  >
                    Forgot password?
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full"
              >
                {loading ? 'Signing in...' : 'Sign in'}
              </button>

              <div className="rounded-lg border border-gray-200 p-4 dark:border-slate-700">
                <p className="text-sm font-medium text-gray-800 dark:text-slate-200">Prefer a code?</p>
                <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">We can email a one-time sign-in code to the address above.</p>
                {otpMessage ? <p className="mt-2 text-sm text-green-700 dark:text-green-300" role="status">{otpMessage}</p> : null}
                {otpRequested ? (
                  <div className="mt-3 space-y-3">
                    <label htmlFor="login-otp" className="block text-sm font-medium text-gray-700 dark:text-slate-200">Six-digit code</label>
                    <input id="login-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void handleVerifyLoginOtp(); } }} className="input-field" />
                    <div className="flex flex-wrap gap-3">
                      <button type="button" onClick={handleVerifyLoginOtp} disabled={loading} className="btn-primary">{loading ? 'Verifying...' : 'Sign in with code'}</button>
                      <button type="button" onClick={handleSendLoginOtp} disabled={loading} className="text-sm text-primary-600 hover:text-primary-500 disabled:opacity-50">Send a new code</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={handleSendLoginOtp} disabled={loading} className="mt-3 text-sm font-semibold text-primary-600 hover:text-primary-500 disabled:opacity-50">Email me a sign-in code</button>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-gray-200 dark:bg-slate-700" />
                <span className="text-xs text-gray-500 dark:text-slate-400">or</span>
                <div className="flex-1 h-px bg-gray-200 dark:bg-slate-700" />
              </div>

                <button
                  type="button"
                  onClick={handleAppleSignIn}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 rounded-md py-2.5 text-sm font-semibold border border-black bg-black text-white hover:bg-neutral-900 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <svg
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path
                      fill="currentColor"
                      d="M16.365 12.11c-.02-2.026 1.65-2.997 1.725-3.046-0.94-1.37-2.4-1.559-2.916-1.58-1.24-.126-2.42.73-3.05.73-.63 0-1.61-.712-2.645-.693-1.36.02-2.615.792-3.312 2.012-1.41 2.443-.36 6.058 1.015 8.04.67.97 1.47 2.06 2.52 2.02 1.01-.04 1.39-.653 2.61-.653 1.22 0 1.57.653 2.645.634 1.095-.02 1.79-1.01 2.46-1.98.77-1.12 1.09-2.21 1.11-2.27-.02-.01-2.12-.81-2.14-3.214ZM14.93 4.77c.56-.68.94-1.63.83-2.57-.81.03-1.79.54-2.37 1.22-.52.6-.98 1.56-.86 2.48.9.07 1.84-.46 2.4-1.13Z"
                    />
                  </svg>
                  <span>Sign in with Apple</span>
                </button>
              <div className="flex items-center justify-end">
                <Link
                  to="/support"
                  className="text-xs text-gray-500 hover:text-primary-600"
                >
                  Need help?
                </Link>
              </div>
            </form>
          )}
        </div>

        <div className="text-center">
          <p className="text-sm text-gray-600 dark:text-slate-300">
            Don't have an account?{' '}
            <Link to={signupPath} className="text-primary-600 hover:text-primary-500 font-medium">
              Get started
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

