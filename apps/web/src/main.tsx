import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { emailInput, loginInput, registration, resetInput, tokenInput, type Account, type AccountResponse } from "@tracker/shared";
import { currentAccount, request, RequestFailure } from "./api";
import "./style.css";
import { ExtensionConsent } from "./ExtensionConsent";
import { Workspace } from "./tracker/Workspace";

const pages = {
  "/": ["Sign in", "Sign in"],
  "/register": ["Create an account", "Create account"],
  "/forgot": ["Forgot your password?", "Send reset link"],
  "/resend": ["Verify your email", "Send verification link"],
  "/verify": ["Confirm your email", "Verify email"],
  "/reset": ["Choose a new password", "Reset password"]
} as const;
type Page = keyof typeof pages;
const page: Page = Object.hasOwn(pages, location.pathname) ? location.pathname as Page : "/";
const token = new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
const recovery = page === "/reset" || page === "/verify";

function App() {
  const [account, setAccount] = useState<Account | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(page === "/");
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [done, setDone] = useState(false);
  const locked = useRef(false);
  useEffect(() => {
    if (page !== "/") return;
    currentAccount().then(setAccount).catch(err => {
      if (err.code !== "UNAUTHENTICATED") setError(err.message);
    }).finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    if (!busy) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, [busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || locked.current) return;
    locked.current = true;
    setBusy(true); setError(""); setNotice("");
    try {

      if (page === "/") {
        const data = loginInput.parse({ email, password });
        try {
          const result = await (await request("login", data)).json() as AccountResponse;
          setAccount(result.user);
        } catch (err) {
          if (!(err instanceof RequestFailure) || err.code) throw err;
          const restored = await currentAccount().catch(() => null);
          if (restored?.email !== data.email) throw err;
          setAccount(restored);
        }
      } else if (page === "/register") {
        await request("register", registration.parse({ email, password }));
        setNotice("Check your inbox for a verification link. If you already have an account, sign in or request a new link.");
      } else if (page === "/forgot" || page === "/resend") {
        await request(page === "/forgot" ? "forgot-password" : "resend-verification", emailInput.parse({ email }));
        setNotice("If your account is eligible, a link will arrive in your inbox. Use the most recent email.");
      } else if (page === "/verify") {
        await request("verify-email", tokenInput.parse({ token }));
        setNotice("Your email is verified. You can now sign in.");
      } else {
        await request("reset-password", resetInput.parse({ token, password }));
        setNotice("Password updated. Sign in with your new password.");
      }
      setPassword("");
      setDone(page !== "/");
    } catch (err) {
      setError(err instanceof RequestFailure ? err.message : "Check your details and try again.");
    } finally { locked.current = false; setBusy(false); }
  }
  if (account && location.pathname === "/extension/connect") return <ExtensionConsent account={account}/>;
  if (account) return <Workspace account={account}/>;
  const showPassword = page === "/" || page === "/register" || page === "/reset";
  const badLink = recovery && !tokenInput.safeParse({ token }).success;
  return <div className="layout">
    <header><a className="brand" href="/"><span className="mark" aria-hidden="true">▤</span>Job Tracker</a></header>
    <main>
      <h1>{pages[page][0]}</h1>

      {page === "/verify" && !done && !badLink && <p>Confirm this email address to activate your account.</p>}
      {badLink && <p role="alert">This link is incomplete. Request a new email below.</p>}
      {!done && !badLink && <form onSubmit={submit} aria-busy={busy}>
        {!account && !recovery && <label>Email address<input type="email" name="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)}/></label>}
        {!account && showPassword && <label>{page === "/reset" ? "New password" : "Password"}<input type="password" name="password" required minLength={page === "/" ? 1 : 12} maxLength={128} autoComplete={page === "/" ? "current-password" : "new-password"} value={password} onChange={e => setPassword(e.target.value)}/>{page !== "/" && <small>Use at least 12 characters.</small>}</label>}
        {!account && page === "/" && <a className="forgot" href="/forgot">Forgot password?</a>}
        <button disabled={busy}>{busy ? "Please wait…" : pages[page][1]}</button>
      </form>}
      {slow && <p role="status">The server is waking up or taking longer to respond. Keep this page open.</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {!account && <nav aria-label="Account options">
        {page === "/" ? <a href="/register">Create an account</a> : <a href="/">Back to sign in</a>}
        {(page === "/" || page === "/register" || page === "/verify" || (page === "/resend" && done)) && <a href="/resend">Resend verification email</a>}
        {(page === "/reset" || (page === "/forgot" && done)) && <a href="/forgot">Request another reset link</a>}
      </nav>}
    </main>
  </div>;
}
createRoot(document.getElementById("root")!).render(<App />);
