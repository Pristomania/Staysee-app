import { removeAppCode } from '../lib/appLock';
import { appLockSession } from '../lib/appLockSession';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { signUpConsentMetadata, type SignUpConsents } from '../lib/consents';
import { signUpInvitationMetadata } from '../lib/referralViewModel';
import { supabase } from '../lib/supabase';
import { ensureUserProfile } from '../lib/ensureProfile';
import {
  clearAuthCallbackFromUrl,
  clearPasswordRecoveryPending,
  clearRecoveryCallbackFromUrl,
  getAuthCallbackTypeFromUrl,
  getPasswordRecoveryOwner,
  hasAuthCallbackInUrl,
  markPasswordRecoveryPending,
  shouldStartInPasswordRecovery,
} from '../lib/passwordRecovery';
import { forgetAuthCallbackNotice, rememberAuthCallbackNotice } from '../lib/authCallbackNotice';
import { rememberRoomDeletedNotice } from '../lib/roomDeletedNotice';
import { withAuthTimeout } from '../lib/authErrors';
import type { Profile } from '../types';
import type { User } from '@supabase/supabase-js';

const AUTH_LOADING_TIMEOUT_MS = 8000;
const DELETED_OWNERS_KEY = 'staysee:deleted-room-owners';

function readDeletedOwners(): Set<string> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(DELETED_OWNERS_KEY) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []);
  } catch { return new Set(); }
}

export type SignUpStatus = 'session' | 'confirm_email' | 'already_registered' | 'error';

export interface SignUpResult {
  error: Error | null;
  status: SignUpStatus;
}

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  /** User opened a password-reset link and must set a new password before using the app. */
  passwordRecoveryPending: boolean;
  /** `captchaToken`: the proof of the "I am not a robot" check, asked by the gateway after 3 wrong passwords (src/lib/signInGuard.ts). */
  signIn: (email: string, password: string, captchaToken?: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, consents?: SignUpConsents, captchaToken?: string, invitationCode?: string | null) => Promise<SignUpResult>;
  signOut: (options?: { resetAppCode?: boolean; scope?: 'local' | 'global' }) => Promise<void>;
  refreshProfile: () => Promise<void>;
  completePasswordRecovery: () => void;
  /** Выйти со смены пароля без сохранения — сброс флага, URL и сессии recovery. */
  abandonPasswordRecovery: () => Promise<void>;
  /** Safety fallback when auth restore hangs — clears session and storage. */
  emergencyResetAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecoveryPending, setPasswordRecoveryPending] = useState(
    () => shouldStartInPasswordRecovery(),
  );
  const identityRef = useRef<{ownerId:string|null;revision:number}>({ownerId:null,revision:0});
  const recoveryOwnerRef = useRef<string|null>(getPasswordRecoveryOwner());
  const recoveryRevisionRef = useRef(0);
  const deletedOwnersRef = useRef<Set<string>>(readDeletedOwners());

  const clearAuthView = useCallback(() => {
    identityRef.current.ownerId = null;
    identityRef.current.revision += 1;
    setUser(null);
    setProfile(null);
  }, []);

  const rejectDeletedOwner = useCallback((ownerId: string, availableFrom: string | null | undefined) => {
    deletedOwnersRef.current.add(ownerId);
    try { sessionStorage.setItem(DELETED_OWNERS_KEY, JSON.stringify([...deletedOwnersRef.current])); } catch { /* in-memory rejection still applies */ }
    rememberRoomDeletedNotice(availableFrom);
    clearPasswordRecoveryPending();
    recoveryOwnerRef.current = null;
    recoveryRevisionRef.current += 1;
    setPasswordRecoveryPending(false);
    clearAuthView();
  }, [clearAuthView]);

  // Must run before getSession() finishes — PASSWORD_RECOVERY is easy to miss otherwise.
  useEffect(() => {
    // Note what the link was before anything cleans the address bar: if nobody ends up signed in, the sign-in screen
    // tells the person their address is confirmed (or that the link is used up).
    rememberAuthCallbackNotice(window.location.hash, window.location.search);

    const callbackType = getAuthCallbackTypeFromUrl();
    if (callbackType === 'recovery') {
      markPasswordRecoveryPending();
      setPasswordRecoveryPending(true);
    } else if (callbackType) {
      // signup / magiclink / invite — not a forced password change
      clearPasswordRecoveryPending();
      recoveryOwnerRef.current = null;
      setPasswordRecoveryPending(false);
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      if (session?.user && deletedOwnersRef.current.has(session.user.id)) {
        clearPasswordRecoveryPending();
        recoveryOwnerRef.current = null;
        setPasswordRecoveryPending(false);
        return;
      }
      if (event === 'PASSWORD_RECOVERY') {
        recoveryRevisionRef.current += 1;
        recoveryOwnerRef.current = session?.user.id ?? null;
        markPasswordRecoveryPending(recoveryOwnerRef.current);
        setPasswordRecoveryPending(true);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        // Let in: nothing more to tell the person about the link.
        forgetAuthCallbackNotice();
        const urlType = getAuthCallbackTypeFromUrl();
        const incomingOwner = session?.user.id ?? null;
        const pending = shouldStartInPasswordRecovery();
        if (pending && incomingOwner && recoveryOwnerRef.current === null && identityRef.current.ownerId === null) {
          recoveryOwnerRef.current = incomingOwner;
          markPasswordRecoveryPending(incomingOwner);
        }
        const sameRecovery = pending && incomingOwner !== null && recoveryOwnerRef.current === incomingOwner;
        if (urlType !== 'recovery' && !sameRecovery) {
          clearPasswordRecoveryPending();
          recoveryOwnerRef.current = null;
          setPasswordRecoveryPending(false);
          if (hasAuthCallbackInUrl()) {
            clearAuthCallbackFromUrl();
          }
        }
      }
      if (event === 'SIGNED_OUT') {
        recoveryOwnerRef.current = null;
        clearPasswordRecoveryPending();
        setPasswordRecoveryPending(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let authSubscription: { unsubscribe: () => void } | null = null;
    // Live events supersede the snapshot read started at mount.
    const identity = identityRef.current;

    const finishLoading = () => {
      if (!cancelled) setLoading(false);
    };

    // A stalled session read must not block the sign-in screen indefinitely.
    const loadingTimeoutId = window.setTimeout(finishLoading, AUTH_LOADING_TIMEOUT_MS);

    async function loadProfileSafe(userId: string, revision: number) {
      const isCurrent = () => !cancelled && identity.ownerId === userId && identity.revision === revision;
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();

        if (!isCurrent()) return;
        if (error) throw error;
        if (data) {
          if (data.room_deletion_requested_at) {
            // Note the message first: by now the sign-in screen is usually gone, and the person must be told why.
            rejectDeletedOwner(userId, data.room_purge_after);
            return;
          }
          setProfile(data);
          return;
        }
        const { data: { user: authUser } } = await supabase.auth.getUser();
        if (!isCurrent() || authUser?.id !== userId) return;
        const ensured = await ensureUserProfile(userId, authUser?.email ?? null);
        if (!isCurrent()) return;
        if (!ensured.ok) {
          setProfile(null);
          return;
        }
        const { data: refetched } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();
        if (isCurrent()) setProfile(refetched);
      } catch {
        if (isCurrent()) setProfile(null);
      }
    }

    function subscribeToAuthChanges() {
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        // getSession owns the initial snapshot. A queued INITIAL_SESSION must not
        // overwrite a later SIGNED_IN/SIGNED_OUT event.
        if (cancelled || _event === 'INITIAL_SESSION') return;

        const revision = ++identity.revision;
        const nextUser = session?.user ?? null;
        if (nextUser && deletedOwnersRef.current.has(nextUser.id)) {
          clearAuthView();
          finishLoading();
          return;
        }
        if (identity.ownerId !== (nextUser?.id ?? null)) setProfile(null);
        identity.ownerId = nextUser?.id ?? null;
        setUser(nextUser);
        finishLoading();

        if (!nextUser) {
          setProfile(null);
          return;
        }

        // Defer Supabase calls — awaiting inside this callback can deadlock auth restore.
        window.setTimeout(() => {
          if (!cancelled && identity.revision === revision) void loadProfileSafe(nextUser.id, revision);
        }, 0);
      });

      authSubscription = subscription;
    }

    async function restoreSession() {
      setLoading(true);
      const revision = identity.revision;

      try {
        const { data, error } = await supabase.auth.getSession();
        if (cancelled || identity.revision !== revision) return;

        if (error) {
          // A failed read does not identify an owner we may log out. SDK signOut
          // acts on mutable session state and could revoke a newer successful login.
          clearAuthView();
          return;
        }

        const session = data.session;
        if (!session?.user) {
          identity.ownerId = null;
          setUser(null);
          setProfile(null);
          return;
        }

        const expiresAt = session.expires_at;
        if (deletedOwnersRef.current.has(session.user.id)) {
          clearPasswordRecoveryPending();
          recoveryOwnerRef.current = null;
          setPasswordRecoveryPending(false);
          clearAuthView();
          return;
        }
        if (expiresAt && expiresAt * 1000 < Date.now()) {
          clearAuthView();
          return;
        }

        identity.ownerId = session.user.id;
        if (shouldStartInPasswordRecovery()) {
          if (recoveryOwnerRef.current === null) {
            recoveryOwnerRef.current = session.user.id;
            markPasswordRecoveryPending(session.user.id);
          } else if (recoveryOwnerRef.current !== session.user.id) {
            clearPasswordRecoveryPending();
            recoveryOwnerRef.current = null;
            setPasswordRecoveryPending(false);
          }
        }
        setUser(session.user);
        // Profile loads in background — must not block render.
        void loadProfileSafe(session.user.id, revision);
      } catch {
        if (cancelled || identity.revision !== revision) return;
        clearAuthView();
      } finally {
        if (!cancelled) {
          finishLoading();
        }
      }
    }

    // No gap without a listener, including StrictMode's effect cleanup/replay.
    subscribeToAuthChanges();
    void restoreSession();

    return () => {
      cancelled = true;
      window.clearTimeout(loadingTimeoutId);
      authSubscription?.unsubscribe();
    };
  }, [clearAuthView, rejectDeletedOwner]);

  async function signIn(email: string, password: string, captchaToken?: string) {
    const recoveryRevision = recoveryRevisionRef.current;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password, ...(captchaToken ? { options: { captchaToken } } : {}) });
    if (error) return { error };

    const identity = identityRef.current;
    const revision = identity.revision;
    const signedIn = data.user;
    const isCurrent = () => !!signedIn && !deletedOwnersRef.current.has(signedIn.id) && identity.revision === revision && identity.ownerId === signedIn.id && recoveryRevisionRef.current === recoveryRevision;
    if (!isCurrent()) return { error: new Error('auth_state_changed') };
    if (signedIn) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('room_deletion_requested_at, room_purge_after')
        .eq('id', signedIn.id)
        .maybeSingle();
      if (!isCurrent()) return { error: new Error('auth_state_changed') };
      if (prof?.room_deletion_requested_at) {
        // The listener has already let the person in, so the app may have left the sign-in screen: note the message too.
        rejectDeletedOwner(signedIn.id, prof.room_purge_after);
        // The day the address opens again goes with the error, so the sign-in screen can show it.
        return { error: Object.assign(new Error('room_deleted'), { availableFrom: prof.room_purge_after ?? null }) };
      }
    }

    // The password has just shown who this is: no code is asked on top of it.
    if (signedIn) appLockSession.open(signedIn.id);
    clearPasswordRecoveryPending();
    recoveryOwnerRef.current = null;
    clearRecoveryCallbackFromUrl();
    setPasswordRecoveryPending(false);
    return { error: null };
  }

  async function signUp(email: string, password: string, consents?: SignUpConsents, captchaToken?: string, invitationCode?: string | null): Promise<SignUpResult> {
    try {
      // The agreements go in the new account's metadata; the database records them with its own time.
      // The code of an invitation link goes the same way: the database links the new account to the inviter the moment it is made
      // (migration 176), so it does not matter on which device the confirmation letter is opened.
      const metadata = {
        ...(consents ? signUpConsentMetadata(consents, typeof navigator === 'undefined' ? '' : navigator.userAgent) : {}),
        ...signUpInvitationMetadata(invitationCode),
      };
      // The confirmation link must lead back to the site the person is on. Without this the link uses the project's
      // "Site URL" setting, which sent the first real tester to localhost (02.11.2026). The address also has to be
      // in the project's list of allowed redirect addresses (Authentication, URL Configuration).
      const emailRedirectTo = typeof window === 'undefined' ? undefined : window.location.origin;
      const { data, error } = await withAuthTimeout(
        supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { captchaToken, ...(Object.keys(metadata).length ? { data: metadata } : {}), ...(emailRedirectTo ? { emailRedirectTo } : {}) },
        }),
      );
      if (error) {
        return { error, status: 'error' };
      }

      // Supabase returns success without identities when email already exists (anti-enumeration).
      const identityCount = data.user?.identities?.length ?? 0;
      if (data.user && identityCount === 0) {
        return { error: null, status: 'already_registered' };
      }

      if (data.session) {
        return { error: null, status: 'session' };
      }

      return { error: null, status: 'confirm_email' };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      return { error, status: 'error' };
    }
  }

  async function signOut(options: { resetAppCode?: boolean; scope?: 'local' | 'global' } = {}) {
    // Keep the device code on ordinary logout; only the explicit password fallback resets it.
    const leaving = identityRef.current.ownerId;
    if (options.resetAppCode && leaving) removeAppCode(window.localStorage, leaving);
    appLockSession.close();
    clearPasswordRecoveryPending();
    setPasswordRecoveryPending(false);
    // «local» closes only this device; without a word every device of the account is signed out (the default of the library).
    await supabase.auth.signOut({ scope: options.scope ?? 'global' });
  }

  function completePasswordRecovery() {
    clearPasswordRecoveryPending();
    recoveryOwnerRef.current = null;
    clearRecoveryCallbackFromUrl();
    setPasswordRecoveryPending(false);
  }

  async function abandonPasswordRecovery() {
    clearPasswordRecoveryPending();
    recoveryOwnerRef.current = null;
    clearRecoveryCallbackFromUrl();
    setPasswordRecoveryPending(false);
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    clearAuthView();
  }

  async function refreshProfile() {
    const identity = identityRef.current;
    const revision = identity.revision;
    if (!user || identity.ownerId !== user.id) return;
    const { data } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (data && identity.ownerId === user.id && identity.revision === revision) setProfile(data);
  }

  async function emergencyResetAuth() {
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      // ignore
    }
    clearPasswordRecoveryPending();
    setPasswordRecoveryPending(false);
    recoveryOwnerRef.current = null;
    clearAuthView();
    setLoading(false);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        passwordRecoveryPending,
        signIn,
        signUp,
        signOut,
        refreshProfile,
        completePasswordRecovery,
        abandonPasswordRecovery,
        emergencyResetAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
