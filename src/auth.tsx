import { LoaderCircle, LockKeyhole, Server, UserPlus } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, authApi, bindAccount, invalidateSession, notifyOtherTabs, SESSION_INVALIDATED, SESSION_STORAGE_KEY, type AccountUser } from "./api";
import { closeAccountCache, hydrateFromServer, selectAccountCache } from "./db";
import { ThemeControl } from "./components/ThemeControl";

interface AuthContextValue {
  user: AccountUser;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthGate.");
  return value;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AccountUser>();
  const [loading, setLoading] = useState(true);
  // Startup session/cache loading is not the same as submitting the sign-in form.
  const [checkingSession, setCheckingSession] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [requiresSetupToken, setRequiresSetupToken] = useState(false);
  const [invalidated, setInvalidated] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    function sessionChanged() {
      cancelled = true;
      closeAccountCache();
      setUser(undefined);
      setInvalidated(true);
    }
    function storageChanged(event: StorageEvent) {
      if (event.key === SESSION_STORAGE_KEY) invalidateSession();
    }
    function checkSession() {
      void authApi.me().catch(() => { /* API identity/expiry responses invalidate; connection failures do not log out. */ });
    }
    window.addEventListener(SESSION_INVALIDATED, sessionChanged);
    window.addEventListener("storage", storageChanged);
    window.addEventListener("focus", checkSession);
    void (async () => {
      try {
        const session = await authApi.me();
        if (cancelled) return;
        bindAccount(session.user.id);
        selectAccountCache(session.user.id);
        await hydrateFromServer();
        if (!cancelled) setUser(session.user);
      } catch (sessionError) {
        if (sessionError instanceof ApiError && sessionError.status === 401) {
          try {
            const status = await authApi.status();
            if (!cancelled) {
              setNeedsSetup(status.needsSetup);
              setRequiresSetupToken(status.requiresSetupToken);
            }
          } catch {
            if (!cancelled) setError("BhMS could not reach its server.");
          }
        } else if (!cancelled) setError("BhMS could not load your account.");
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      window.removeEventListener(SESSION_INVALIDATED, sessionChanged);
      window.removeEventListener("storage", storageChanged);
      window.removeEventListener("focus", checkSession);
    };
  }, []);

  async function authenticate(username: string, password: string, setupToken?: string) {
    if (loading || invalidated) return;
    setLoading(true);
    setError(undefined);
    try {
      const result = needsSetup ? await authApi.setup(username, password, setupToken) : await authApi.login(username, password);
      notifyOtherTabs();
      bindAccount(result.user.id);
      selectAccountCache(result.user.id);
      await hydrateFromServer();
      setUser(result.user);
      setNeedsSetup(false);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Sign in failed.");
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    try {
      await authApi.logout();
      notifyOtherTabs();
      invalidateSession();
    } catch (nextError) {
      setError(nextError instanceof Error ? `Sign out failed: ${nextError.message}` : "Sign out failed. Please try again.");
    }
  }

  const context = useMemo(() => user ? { user, logout } : null, [user]);
  if (invalidated) return <main className="auth-page"><section className="auth-panel"><h1>Session ended or changed</h1><p>Reload to sign in or continue with the account now active in this browser. Unsaved changes were not transferred to another account.</p><button className="button-primary" onClick={() => window.location.reload()}>Reload</button></section></main>;
  if (user && context) return <AuthContext.Provider value={context}>{error && <div role="alert" className="auth-error">{error}</div>}{children}</AuthContext.Provider>;
  // Keep the normal page background until the authenticated snapshot is ready.
  // Do not flash a sign-in form, splash screen or another account's cached data.
  if (checkingSession) return null;
  return <SignInScreen needsSetup={needsSetup} requiresSetupToken={requiresSetupToken} loading={loading} error={error} onSubmit={authenticate} />;
}

function SignInScreen({ needsSetup, requiresSetupToken, loading, error, onSubmit }: { needsSetup: boolean; requiresSetupToken: boolean; loading: boolean; error?: string; onSubmit: (username: string, password: string, setupToken?: string) => Promise<void> }) {
  const [passwordMismatch, setPasswordMismatch] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (needsSetup && password !== String(form.get("confirmPassword") ?? "")) {
      setPasswordMismatch(true);
      return;
    }
    setPasswordMismatch(false);
    void onSubmit(String(form.get("username") ?? "").trim(), password, String(form.get("setupToken") ?? ""));
  }

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="brand-lockup auth-brand"><span className="brand-mark" aria-hidden="true">B</span><div><strong>BhMS</strong><span>Behold My Stuff</span></div></div>
        <span className="eyebrow">{needsSetup ? "First-run setup" : "Private collection"}</span>
        <h1>{needsSetup ? "Create the administrator" : "Return to the archive"}</h1>
        <p>{needsSetup ? "This first account can create the remaining household or club accounts." : "Sign in to load your collection from the BhMS server."}</p>
        <form onSubmit={submit}>
          {needsSetup && requiresSetupToken && <label className="field"><span>Operator setup token</span><input name="setupToken" type="password" required autoComplete="off" /><small>Use the secret configured by the server operator.</small></label>}
          <label className="field"><span>Username</span><input name="username" required minLength={3} maxLength={40} autoComplete="username" /></label>
          <label className="field"><span>Password</span><input name="password" type="password" required minLength={12} maxLength={200} autoComplete={needsSetup ? "new-password" : "current-password"} /></label>
          {needsSetup && <label className="field"><span>Confirm password</span><input name="confirmPassword" type="password" required minLength={12} maxLength={200} autoComplete="new-password" /></label>}
          {(error || passwordMismatch) && <div className="auth-error">{passwordMismatch ? "The passwords do not match." : error}</div>}
          <button className="button-primary" type="submit" disabled={loading}>{loading ? <LoaderCircle className="spin" size={17} /> : needsSetup ? <UserPlus size={17} /> : <LockKeyhole size={17} />}{loading ? "Connecting…" : needsSetup ? "Create administrator" : "Sign in"}</button>
        </form>
        <div className="auth-server-note"><Server size={15} /><span>Data is stored in your private server account.</span></div>
        <ThemeControl />
      </section>
    </main>
  );
}
