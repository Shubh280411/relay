import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';

const MAX_DISPLAY_NAME_LENGTH = 80;
const MAX_EMAIL_LENGTH = 254;
const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

function sanitizeDisplayName(raw: string | null | undefined, emailFallback?: string | null): string {
  const cleaned = (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned) return cleaned.slice(0, MAX_DISPLAY_NAME_LENGTH);
  const fromEmail = (emailFallback ?? '').split('@')[0]?.trim() || 'Relay User';
  return fromEmail.slice(0, MAX_DISPLAY_NAME_LENGTH);
}

function normalizeEmail(raw: string | null | undefined): string {
  return (raw ?? '').trim().toLowerCase().slice(0, MAX_EMAIL_LENGTH);
}

export function formatAuthError(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/missing-password':
      return 'Please enter your password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Incorrect email or password. Please try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet. Enable it in Firebase Console → Authentication → Sign-in method → Email/Password.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed. Please try again.';
  }
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  needsEmailVerification: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshVerification: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Deduplicate concurrent profile syncs per UID so onAuthStateChanged and sign-in
// callbacks never race two setDoc() calls (the second would evaluate as an update
// and fail immutable createdAt checks in Firestore rules).
const inFlightProfileSyncs = new Map<string, Promise<void>>();

async function runProfileSync(firebaseUser: User, explicitName?: string): Promise<void> {
  if (!firebaseUser.emailVerified) return;
  const uid = firebaseUser.uid;
  const email = normalizeEmail(firebaseUser.email);
  if (!VALID_ID_PATTERN.test(uid) || email.length < 3) return;

  // Ensure the ID token (including email_verified claim) is fresh before writing
  try {
    await firebaseUser.getIdToken();
  } catch {
    return;
  }

  const displayName = sanitizeDisplayName(explicitName ?? firebaseUser.displayName, email);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
    if (exists && snap.data()?.displayName === displayName) {
      return;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!exists) {
    try {
      await setDoc(ref, {
        uid,
        displayName,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      // If another tab created the document concurrently, re-check once and only
      // update displayName/updatedAt instead of failing on immutable createdAt.
      const recheck = await getDoc(ref).catch(() => null);
      if (recheck?.exists()) {
        if (recheck.data()?.displayName !== displayName) {
          try {
            await updateDoc(ref, {
              displayName,
              updatedAt: serverTimestamp(),
            });
          } catch (updateErr) {
            handleFirestoreError(updateErr, OperationType.UPDATE, path);
          }
        }
        return;
      }
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

function syncVerifiedUserProfile(firebaseUser: User, explicitName?: string): Promise<void> {
  const existing = inFlightProfileSyncs.get(firebaseUser.uid);
  if (existing) return existing;

  const task = runProfileSync(firebaseUser, explicitName).finally(() => {
    inFlightProfileSyncs.delete(firebaseUser.uid);
  });
  inFlightProfileSyncs.set(firebaseUser.uid, task);
  return task;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [, setProfileTick] = useState(0);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser && firebaseUser.emailVerified) {
        void syncVerifiedUserProfile(firebaseUser).catch((err) => {
          console.error('Profile sync error:', err);
        });
      }
    });
    return unsubscribe;
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const cleanEmail = normalizeEmail(email);
    await signInWithEmailAndPassword(auth, cleanEmail, password);
    // onAuthStateChanged handles profile sync once auth state updates
  }, []);

  const signUpWithEmail = useCallback(async (name: string, email: string, password: string) => {
    const cleanEmail = normalizeEmail(email);
    const cleanName = sanitizeDisplayName(name, cleanEmail);
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    await updateProfile(cred.user, { displayName: cleanName });
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification email delivery may fail briefly if throttled; user can resend later
    }
    setUser(auth.currentUser);
    setProfileTick((n) => n + 1);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
    // onAuthStateChanged handles profile sync once auth state updates
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const cleanEmail = normalizeEmail(email);
    await sendPasswordResetEmail(auth, cleanEmail);
  }, []);

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshVerification = useCallback(async () => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const updated = auth.currentUser;
    if (updated) {
      setUser(updated);
      setProfileTick((n) => n + 1);
      if (updated.emailVerified) {
        await updated.getIdToken(true);
        await syncVerifiedUserProfile(updated);
      }
      return updated.emailVerified;
    }
    return false;
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const needsEmailVerification = Boolean(user && !user.emailVerified);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        needsEmailVerification,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        sendPasswordReset,
        resendVerification,
        refreshVerification,
        signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
