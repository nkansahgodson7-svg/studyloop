"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { EarlyFetch } from "@/components/EarlyFetch";
import { ScreenSection } from "@/components/ui/ScreenSection";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useSheet } from "@/components/ui/Sheet";
import { SheetFrame } from "@/components/ui/Sheet";
import { Icon } from "@/components/ui/icons";
import { DailyGoalSheet } from "@/components/review/DailyGoalCard";
import { clearSessionCaches, meCache, summaryCache, notebookViewsCache } from "@/lib/client/cache";
import { authRedirectFor } from "@/lib/client/api";
import { startOptimisticNav } from "@/lib/client/optimistic-nav";
import { Avatar } from "@/components/ui/Avatar";
import { AVATARS, chooseAvatar, useAvatar } from "@/lib/client/avatar";
import { DEMO_EMAIL } from "@/lib/client/demo";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";

export default function ProfilePage() {
  const { toast } = useToast();
  const { open } = useSheet();
  const router = useRouter();
  const [me, setMe] = useState(() => meCache.get());
  const [summary, setSummary] = useState(() => summaryCache.get());
  const [unauthorized, setUnauthorized] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    const unsubscribeMe = meCache.subscribe((user) => {
      if (active) setMe(user);
    });
    const unsubscribeSummary = summaryCache.subscribe((stats) => {
      if (active) setSummary(stats);
    });

    void Promise.all([meCache.load(), summaryCache.load()]).catch((error) => {
      if (!active) return;
      const redirect = authRedirectFor(error);
      if (redirect) {
        if (redirect === "/account-disabled") {
          router.replace(redirect);
        } else {
          setUnauthorized(true);
        }
        return;
      }
      toast("Could not load your account");
    });

    return () => {
      active = false;
      unsubscribeMe();
      unsubscribeSummary();
    };
  }, [router, toast]);

  if (unauthorized) {
    return (
      <ScreenSection>
        <div className="px">
          <div className="empty">
            <p className="h3">Signed out</p>
            <p className="small">Your session has ended. Sign in again to continue.</p>
            <a className="btn btn--primary btn--sm" href="/login">
              Back to login
            </a>
          </div>
        </div>
      </ScreenSection>
    );
  }

  const name = me?.email?.split("@")[0] || "Learner";
  const avatar = useAvatar();

  return (
    <ScreenSection className="has-tabbar">
      <EarlyFetch urls={["/api/auth/me", "/api/me/summary"]} />
      <div className="greet">
        <div className="greet__text">
          <h1 className="h1">Profile</h1>
        </div>
      </div>
      <div className="px stack--20" style={{ marginTop: 14 }}>
        <div className="profile-hero">
          <button
            className="avatar-orb"
            type="button"
            aria-label="Change avatar"
            onClick={() => open(<AvatarSheet />)}
          >
            <Avatar className="avatar avatar--xl" spec={avatar} />
            <span className="avatar-orb__edit" aria-hidden="true">
              <Icon name="edit" size={14} />
            </span>
          </button>
          <p className="profile__name">{me ? name : <Skeleton height={14} width={120} />}</p>
          <p className="profile__mail">{me?.email ?? "…"}</p>
          {summary && summary.streak > 0 ? (
            <span className="chip chip--brand">
              <Icon name="flame" size={13} /> {summary.streak}-day streak
            </span>
          ) : null}
        </div>

        <div className="profile-stats">
          <div>
            <strong>{summary?.streak ?? "–"}</strong>
            <span>day streak</span>
          </div>
          <div>
            <strong>{summary?.cardsTotal ?? "–"}</strong>
            <span>cards</span>
          </div>
          <div>
            <strong>{summary?.reviewedToday ?? "–"}</strong>
            <span>today</span>
          </div>
        </div>

        <button className="setting-row" type="button" onClick={() => open(<SettingsSheet />)}>
          <span className="setting-row__icon">
            <Icon name="sliders" size={18} />
          </span>
          <span className="setting-row__main">
            <span className="setting-row__title">Settings</span>
            <span className="setting-row__sub">Password, daily goal, AI key</span>
          </span>
          <span className="setting-row__trail">
            <Icon name="chevron" size={18} />
          </span>
        </button>

        <button
          className="btn btn--secondary btn--block"
          type="button"
          disabled={signingOut}
          aria-busy={signingOut}
          onClick={async () => {
            if (signingOut) return;
            setSigningOut(true);
            try {
              await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
              clearSessionCaches();
              router.push("/login");
            } finally {
              setSigningOut(false);
            }
          }}
        >
          {signingOut ? (
            <>
              <span className="spinner" /> Signing out…
            </>
          ) : (
            <>
              <Icon name="logout" size={17} /> Sign out
            </>
          )}
        </button>
        <p className="tiny muted center">StudyLoop · v1.0</p>
      </div>
    </ScreenSection>
  );
}

/**
 * Self-contained so its Save/Remove buttons can show progress: the sheet keeps
 * a snapshot of the node it was opened with, so state held by the page never
 * reaches the button inside the sheet.
 */
function KeySheet({ hasKey, onSaved }: { hasKey: boolean; onSaved: () => void }) {
  const { close, back } = useSheet();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const busy = saving || removing;

  async function saveKey(data: FormData) {
    const key = String(data.get("key") ?? "").trim();
    if (!key || busy) return;
    setSaving(true);
    try {
      const res = await fetch("/api/me/key", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key })
      });
      if (res.status === 201) {
        close();
        toast("Personal key saved");
        onSaved();
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      toast(body?.error ?? "Could not save key");
    } catch {
      toast("Network error — try again");
    } finally {
      setSaving(false);
    }
  }

  async function removeKey() {
    if (busy) return;
    setRemoving(true);
    try {
      const res = await fetch("/api/me/key", { method: "DELETE" });
      if (res.ok) {
        close();
        toast("Personal key removed");
        onSaved();
        return;
      }
      toast("Could not remove key");
    } catch {
      toast("Network error — try again");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <SheetFrame
      title="AI key"
      sub={hasKey ? "A personal key is active" : "Using the workspace key"}
      formId="keyForm"
      onSubmit={(data) => void saveKey(data)}
      body={
        <>
          <div className="field">
            <label className="label" htmlFor="groqKey">
              Groq API key
            </label>
            <input
              className="input"
              id="groqKey"
              name="key"
              type="password"
              autoComplete="off"
              placeholder="gsk_…"
              required
              disabled={busy}
            />
          </div>
          <p className="hint">Encrypted server-side with AES-GCM and never shown again.</p>
        </>
      }
      foot={
        <>
          <button className="btn btn--primary btn--block" type="submit" form="keyForm" disabled={busy} aria-busy={saving}>
            {saving ? (
              <>
                <span className="spinner" /> Saving…
              </>
            ) : (
              "Save key"
            )}
          </button>
          {hasKey ? (
            <button
              className="btn btn--danger btn--block"
              type="button"
              disabled={busy}
              aria-busy={removing}
              onClick={() => void removeKey()}
            >
              {removing ? (
                <>
                  <span className="spinner" /> Removing…
                </>
              ) : (
                "Remove personal key"
              )}
            </button>
          ) : null}
          <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={back}>
            Cancel
          </button>
        </>
      }
    />
  );
}

/** Change-password form in a sheet, so Settings keeps its place. The /change-password page stays for the forced-change flow. */
function PasswordSheet() {
  const { close, back } = useSheet();
  const { toast } = useToast();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(data: FormData) {
    if (saving) return;
    const currentPassword = String(data.get("currentPassword") ?? "");
    const newPassword = String(data.get("newPassword") ?? "");
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== data.get("confirmPassword")) {
      setError("New passwords do not match.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      if (res.ok) {
        clearSessionCaches();
        close();
        toast("Password updated");
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.status === 401 && !body?.error) {
        router.replace("/login");
        return;
      }
      setError(body?.error ?? `Could not update password (${res.status})`);
    } catch {
      setError("Network error — try again");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SheetFrame
      title="Change password"
      formId="passwordForm"
      onSubmit={(data) => void save(data)}
      body={
        <>
          <div className="field">
            <label className="label" htmlFor="pw-current">Current password</label>
            <input className="input" id="pw-current" name="currentPassword" type="password" autoComplete="current-password" required disabled={saving} />
          </div>
          <div className="field">
            <label className="label" htmlFor="pw-new">New password (min {MIN_PASSWORD_LENGTH} chars)</label>
            <input className="input" id="pw-new" name="newPassword" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} disabled={saving} />
          </div>
          <div className="field">
            <label className="label" htmlFor="pw-confirm">Confirm new password</label>
            <input className="input" id="pw-confirm" name="confirmPassword" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} disabled={saving} />
          </div>
          <p className="form-error" role="alert" hidden={error === null}>
            {error ?? ""}
          </p>
        </>
      }
      foot={
        <>
          <button className="btn btn--primary btn--block" type="submit" form="passwordForm" disabled={saving} aria-busy={saving}>
            {saving ? (
              <>
                <span className="spinner" /> Saving…
              </>
            ) : (
              "Update password"
            )}
          </button>
          <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={back}>
            Cancel
          </button>
        </>
      }
    />
  );
}

/**
 * Self-contained: the sheet keeps a snapshot of the node it was opened with,
 * so it reads the caches itself instead of taking the page's state.
 */
function SettingsSheet() {
  const { open, close } = useSheet();
  const { toast } = useToast();
  const router = useRouter();
  const [me, setMe] = useState(() => meCache.get());
  const [summary, setSummary] = useState(() => summaryCache.get());
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    const unsubscribeMe = meCache.subscribe(setMe);
    const unsubscribeSummary = summaryCache.subscribe(setSummary);
    return () => {
      unsubscribeMe();
      unsubscribeSummary();
    };
  }, []);

  async function reloadMe() {
    try {
      await meCache.load({ force: true });
    } catch {
      toast("Could not refresh your account");
    }
  }

  async function reloadAll() {
    try {
      await Promise.all([meCache.load({ force: true }), summaryCache.load({ force: true })]);
    } catch {
      toast("Could not refresh your account");
    }
  }

  const hasKey = Boolean(me?.hasPersonalKey);
  // Demo-only affordance: reset replaces every notebook with the seeded set,
  // which would wipe a real account's work.
  const isDemoAccount = (me?.email ?? "").toLowerCase() === DEMO_EMAIL;

  function openKeySheet() {
    open(<KeySheet hasKey={hasKey} onSaved={() => void reloadMe()} />);
  }

  return (
    <SheetFrame
      title="Settings"
      body={<div className="stack--20">
        <section className="stack--8">
          <div className="section-head" style={{ marginBottom: 2 }}>
            <h2>Account</h2>
          </div>
          <button
            className="setting-row"
            type="button"
            onClick={() => open(<PasswordSheet />)}
          >
            <span className="setting-row__icon">
              <Icon name="key" size={18} />
            </span>
            <span className="setting-row__main">
              <span className="setting-row__title">Password</span>
              <span className="setting-row__sub">Change the password for this account</span>
            </span>
            <span className="setting-row__trail">
              <Icon name="chevron" size={18} />
            </span>
          </button>
        </section>

        <section className="stack--8">
          <div className="section-head" style={{ marginBottom: 2 }}>
            <h2>Study</h2>
          </div>
          <button
            className="setting-row"
            type="button"
            onClick={() => open(<DailyGoalSheet current={summary?.dailyGoal ?? 20} />)}
          >
            <span className="setting-row__icon">
              <Icon name="flame" size={18} />
            </span>
            <span className="setting-row__main">
              <span className="setting-row__title">Daily goal</span>
              <span className="setting-row__sub">
                {summary ? `${summary.dailyGoal} cards a day` : "Cards to review each day"}
              </span>
            </span>
            <span className="setting-row__trail">
              <Icon name="chevron" size={18} />
            </span>
          </button>
        </section>

        <section className="stack--8">
          <div className="section-head" style={{ marginBottom: 2 }}>
            <h2>AI</h2>
          </div>
          <button className="setting-row" type="button" onClick={openKeySheet}>
            <span className="setting-row__icon">
              <Icon name="sparkle" size={18} />
            </span>
            <span className="setting-row__main">
              <span className="setting-row__title">AI key</span>
              <span className="setting-row__sub">{hasKey ? "Personal key active" : "Using the workspace key"}</span>
            </span>
            <span className="setting-row__trail">
              {hasKey ? <span className="chip chip--brand">On</span> : ""}
              <Icon name="chevron" size={18} />
            </span>
          </button>
        </section>

        {me?.role === "admin" ? (
          <section className="stack--8">
            <div className="section-head" style={{ marginBottom: 2 }}>
              <h2>Admin</h2>
            </div>
            <button
              className="setting-row"
              type="button"
              onClick={() => {
                close();
                startOptimisticNav("/admin");
                router.push("/admin");
              }}
            >
              <span className="setting-row__icon">
                <Icon name="layers" size={18} />
              </span>
              <span className="setting-row__main">
                <span className="setting-row__title">Admin dashboard</span>
                <span className="setting-row__sub">Users, signups, and study activity</span>
              </span>
              <span className="setting-row__trail">
                <Icon name="chevron" size={18} />
              </span>
            </button>
          </section>
        ) : null}

        {isDemoAccount ? (
          <section className="stack--8">
            <div className="section-head" style={{ marginBottom: 2 }}>
              <h2>Data</h2>
            </div>
            <button
              className="setting-row"
              type="button"
              disabled={resetting}
              aria-busy={resetting}
              onClick={async () => {
                setResetting(true);
                try {
                  const res = await fetch("/api/me/reset-demo", { method: "POST" });
                  if (res.ok) {
                    toast("Demo data restored");
                    clearSessionCaches();
                    notebookViewsCache.invalidate();
                    void reloadAll();
                  } else {
                    toast("Could not reset demo data");
                  }
                } finally {
                  setResetting(false);
                }
              }}
            >
              <span className="setting-row__icon">
                <Icon name="rotate" size={18} />
              </span>
              <span className="setting-row__main">
                <span className="setting-row__title">Reset demo data</span>
                <span className="setting-row__sub">
                  {resetting ? "Restoring…" : "Restore the three seeded notebooks"}
                </span>
              </span>
              <span className="setting-row__trail">
                <Icon name="chevron" size={18} />
              </span>
            </button>
          </section>
        ) : null}

      </div>}
      foot={
        <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={close}>
          Done
        </button>
      }
    />
  );
}

function AvatarSheet() {
  const { close, back } = useSheet();
  const { toast } = useToast();
  const current = useAvatar();
  const [saving, setSaving] = useState<string | null>(null);

  async function pick(id: string) {
    if (saving !== null) return;
    setSaving(id);
    const saved = await chooseAvatar(id);
    if (!saved) {
      toast("Could not save your avatar");
      setSaving(null);
      return;
    }
    toast("Avatar updated");
    close();
  }

  return (
    <SheetFrame
      title="Choose your avatar"
      body={
        <div className="stack--16">
          {(["male", "female"] as const).map((gender) => (
            <section key={gender} className="stack--8">
              <p className="eyebrow">{gender === "male" ? "Guys" : "Girls"}</p>
              <div className="avatar-grid">
                {AVATARS.filter((a) => a.gender === gender).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`avatar-pick${a.id === current.id ? " is-selected" : ""}`}
                    style={{ position: "relative" }}
                    aria-pressed={a.id === current.id}
                    aria-label={`${gender} avatar ${a.id}`}
                    disabled={saving !== null}
                    aria-busy={saving === a.id}
                    onClick={() => void pick(a.id)}
                  >
                    <Avatar spec={a} />
                    {saving === a.id ? (
                      <span
                        aria-hidden="true"
                        style={{
                          position: "absolute",
                          inset: 0,
                          display: "grid",
                          placeItems: "center",
                          background: "rgba(13, 16, 24, 0.35)"
                        }}
                      >
                        <span className="spinner" />
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      }
      foot={
        <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={back}>
          Cancel
        </button>
      }
    />
  );
}
