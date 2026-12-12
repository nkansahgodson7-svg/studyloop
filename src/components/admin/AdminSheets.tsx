"use client";

import { useState } from "react";
import { SheetFrame, useSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";

export function ConfirmSheet({
  title,
  sub,
  body,
  label,
  danger = true,
  onConfirm
}: {
  title: string;
  sub?: string;
  body: string;
  label: string;
  danger?: boolean;
  /**
   * Resolve to `true` to close on success, or to an error string to show it
   * inline and keep the sheet open. Resolve to nothing when the caller manages
   * the stack itself (e.g. swaps in a result sheet).
   */
  onConfirm: () => void | boolean | string | Promise<void | boolean | string>;
}) {
  const { close, back } = useSheet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await onConfirm();
      if (result === false) {
        setError("Couldn’t complete that. Try again.");
        return;
      }
      if (typeof result === "string" && result.length > 0) {
        setError(result);
        return;
      }
      if (result === true) close();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn’t complete that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetFrame
      title={title}
      sub={sub}
      body={
        <>
          <p className="small text-pretty admin-sheet-text">{body}</p>
          {error ? (
            <p className="form-error" role="alert" style={{ marginTop: 10 }}>
              {error}
            </p>
          ) : null}
        </>
      }
      foot={
        <>
          <button
            className={`btn btn--block ${danger ? "btn--danger" : "btn--primary"}`}
            type="button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void confirm()}
          >
            {busy ? (
              <>
                <span className="spinner" /> Working…
              </>
            ) : (
              label
            )}
          </button>
          <button className="btn btn--ghost btn--sm btn--block" type="button" disabled={busy} onClick={back}>
            Cancel
          </button>
        </>
      }
    />
  );
}

export function ResetResultSheet({
  email,
  password,
  expiresAt
}: {
  email: string;
  password: string;
  expiresAt: string;
}) {
  const { close } = useSheet();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      toast("Temporary password copied");
    } catch {
      toast("Select the password and copy it manually");
    }
  }

  return (
    <SheetFrame
      title="Password reset"
      sub={email}
      body={
        <div className="stack--8">
          <p className="small text-pretty admin-sheet-text">
            Share this temporary password securely. The user must replace it at their first
            sign-in. It expires {new Date(expiresAt).toLocaleString()}, and their existing sessions
            have been signed out.
          </p>
          <div className="admin-temp">
            <code>{password}</code>
            <button className="btn btn--secondary btn--sm" type="button" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      }
      foot={
        <button className="btn btn--primary btn--block" type="button" onClick={close}>
          Done
        </button>
      }
    />
  );
}

export function NewUserSheet({
  onCreate
}: {
  onCreate: (input: {
    email: string;
    password: string;
    role: "user" | "admin";
  }) => Promise<string | null>;
}) {
  const { close } = useSheet();
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = "admin-new-user";

  async function submit(form: FormData) {
    if (busy) return;
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const role = form.get("role") === "admin" ? "admin" : "user";
    setBusy(true);
    setError(null);
    const message = await onCreate({ email, password, role });
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    close();
    toast(`Created ${email}`);
  }

  return (
    <SheetFrame
      title="New user"
      sub="Create an account with a temporary password."
      formId={formId}
      onSubmit={(form) => void submit(form)}
      body={
        <div className="stack--16">
          <div className="field">
            <label className="label" htmlFor="admin-new-email">
              Email
            </label>
            <input
              className="input"
              id="admin-new-email"
              name="email"
              type="email"
              autoComplete="off"
              required
              disabled={busy}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="admin-new-password">
              Password (min {MIN_PASSWORD_LENGTH} chars)
            </label>
            <input
              className="input"
              id="admin-new-password"
              name="password"
              type="text"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
              disabled={busy}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="admin-new-role">
              Role
            </label>
            <select className="input" id="admin-new-role" name="role" defaultValue="user" disabled={busy}>
              <option value="user">user</option>
              <option value="admin">admin</option>
            </select>
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      }
      foot={
        <button className="btn btn--primary btn--block" type="submit" form={formId} disabled={busy} aria-busy={busy}>
          {busy ? (
            <>
              <span className="spinner" /> Creating…
            </>
          ) : (
            "Create user"
          )}
        </button>
      }
    />
  );
}
