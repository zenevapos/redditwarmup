"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { firebaseConfig } from "@/lib/firebaseConfig";
import { ActivityLogEntry, DashboardState } from "@/lib/types";
import {
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  UserCheck,
} from "lucide-react";

const PHASE_RULES_TABLE = [
  {
    phase: 1,
    days: "Days 1–4",
    name: "Read-Only Lurker",
    writes: "Blocked (0 writes)",
    links: "Blocked",
    promo: "Blocked",
  },
  {
    phase: 2,
    days: "Days 5–8",
    name: "Text Posts Only",
    writes: "Max 1 text post / 48h",
    links: "Blocked",
    promo: "Blocked",
  },
  {
    phase: 3,
    days: "Days 9–14",
    name: "Helpful Commenting",
    writes: "1–2 comments / 24h",
    links: "Blocked",
    promo: "Blocked",
  },
  {
    phase: 4,
    days: "Day 15+",
    name: "Established (90/10)",
    writes: "Up to 1/hr, 5/day",
    links: "Allowed",
    promo: "Max 10% of posts",
  },
];

export default function AdminPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [refreshingToken, setRefreshingToken] = useState(false);
  const [syncingKarma, setSyncingKarma] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);

  const [logLevel, setLogLevel] = useState<"all" | ActivityLogEntry["level"]>("all");
  const [logSearch, setLogSearch] = useState("");

  const loadState = useCallback(async () => {
    try {
      setError(null);
      const res = await api.getDashboardState();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin state.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const handleRefreshToken = async () => {
    setRefreshingToken(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.refreshTokenNow();
      setNotice(
        `Reddit OAuth2 token refreshed via ${res.method}. New expiry: ${new Date(
          res.expiresAt
        ).toLocaleString()}.`
      );
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Token refresh failed.");
    } finally {
      setRefreshingToken(false);
    }
  };

  const handleSyncKarma = async () => {
    setSyncingKarma(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncKarma();
      setNotice(
        `Checked ${res.checked} published post(s).${
          res.autoPaused ? ` Auto-pause triggered: ${res.pauseReason}` : " All healthy."
        }`
      );
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Karma sync failed.");
    } finally {
      setSyncingKarma(false);
    }
  };

  const handleTogglePause = async (pause: boolean) => {
    setTogglingPause(true);
    setError(null);
    setNotice(null);
    try {
      await api.togglePause({ pause, hours: 72 });
      setNotice(
        pause
          ? "Publishing queue manually paused for 72 hours."
          : "Publishing queue resumed."
      );
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update pause state.");
    } finally {
      setTogglingPause(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const logs = data?.activityLogs ?? [];
    return logs.filter((l) => {
      if (logLevel !== "all" && l.level !== logLevel) return false;
      if (logSearch.trim()) {
        const q = logSearch.toLowerCase();
        return (
          l.message.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          (l.subreddit?.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    });
  }, [data, logLevel, logSearch]);

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-reddit-orange" />
        Loading Admin Console...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-reddit-orange" />
            <h1 className="text-2xl font-bold text-white">Admin Control Center</h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Manage OAuth2 token health, safety guardrails, Cloud Scheduler jobs, and
            system audit logs.
          </p>
        </div>

        <Link
          href="/setup"
          className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          Update API Credentials
        </Link>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-800 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-800 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {/* Top Infrastructure & Operator Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <UserCheck className="h-4 w-4 text-emerald-400" />
            Admin Operator
          </div>
          <p className="mt-3 text-base font-semibold text-white">
            {user?.displayName || "Single-User Admin"}
          </p>
          <p className="text-xs text-slate-400">{user?.email || "Local mode"}</p>
          <p className="mt-3 text-[11px] text-slate-500">
            UID: <span className="font-mono text-slate-400">{user?.uid || "—"}</span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <Database className="h-4 w-4 text-sky-400" />
            Firebase Infrastructure
          </div>
          <p className="mt-3 text-base font-semibold text-white">
            {firebaseConfig.projectId || "Not configured"}
          </p>
          <p className="text-xs text-slate-400">
            Region: us-central1 · Firestore + Auth enabled
          </p>
          <div className="mt-3 flex items-center gap-1.5 text-xs text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Secrets isolated in server-only collection</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <KeyRound className="h-4 w-4 text-reddit-orange" />
            Reddit OAuth2 Token
          </div>
          <p className="mt-3 text-base font-semibold text-white">
            {data?.configured ? `u/${data.config?.redditUsername}` : "Not connected"}
          </p>
          <p className="text-xs text-slate-400">
            Expires:{" "}
            {data?.config?.tokenExpiresAt
              ? new Date(data.config.tokenExpiresAt).toLocaleString()
              : "—"}
          </p>
          <button
            type="button"
            onClick={handleRefreshToken}
            disabled={refreshingToken || !data?.configured}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshingToken ? "animate-spin" : ""}`}
            />
            {refreshingToken ? "Refreshing..." : "Refresh Token Now"}
          </button>
        </div>
      </div>

      {/* Operational Controls & Guardrails */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-reddit-orange" />
            <h2 className="text-sm font-semibold text-white">
              Queue &amp; Safety Controls
            </h2>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-400">Queue State</span>
              <span
                className={`font-semibold ${
                  data?.safety.isPaused ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {data?.safety.isPaused ? "PAUSED" : "ACTIVE"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-400">Hourly / Daily Writes</span>
              <span className="font-semibold text-white">
                {data?.safety.writesLastHour ?? 0}/1 hr ·{" "}
                {data?.safety.writesLast24Hours ?? 0}/5 day
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-400">Cloud Tasks Jitter</span>
              <span className="font-semibold text-white">±10 min · 3x backoff</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-400">Auto-Pause Policy</span>
              <span className="font-semibold text-white">
                72h on removal / score ≤ -3
              </span>
            </div>
          </div>

          {data?.safety.isPaused && data.safety.pauseReason && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-800/70 bg-amber-950/40 p-3 text-xs text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{data.safety.pauseReason}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {data?.safety.isPaused ? (
              <button
                type="button"
                onClick={() => handleTogglePause(false)}
                disabled={togglingPause}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <PlayCircle className="h-4 w-4" />
                Resume Queue
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleTogglePause(true)}
                disabled={togglingPause}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                <PauseCircle className="h-4 w-4" />
                Emergency Pause (72h)
              </button>
            )}

            <button
              type="button"
              onClick={handleSyncKarma}
              disabled={syncingKarma || !data?.configured}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingKarma ? "animate-spin" : ""}`}
              />
              Force Karma &amp; Removal Check
            </button>
          </div>
        </div>

        {/* Warm-Up Phase Policy Matrix */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold text-white">
            Warm-Up Phase Engine Policy
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Enforced both when scheduling and immediately prior to Reddit submission.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Phase</th>
                  <th className="py-2 pr-3">Window</th>
                  <th className="py-2 pr-3">Write Cadence</th>
                  <th className="py-2 pr-3">Links</th>
                  <th className="py-2">Product Mentions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {PHASE_RULES_TABLE.map((row) => {
                  const isActive = data?.phase?.phase === row.phase;
                  return (
                    <tr
                      key={row.phase}
                      className={isActive ? "bg-reddit-orange/10 text-white" : "text-slate-300"}
                    >
                      <td className="py-3 pr-3 font-semibold">
                        Phase {row.phase}
                        {isActive && (
                          <span className="ml-2 rounded-full bg-reddit-orange px-2 py-0.5 text-[10px] text-white">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3">{row.days}</td>
                      <td className="py-3 pr-3">{row.writes}</td>
                      <td className="py-3 pr-3">{row.links}</td>
                      <td className="py-3">{row.promo}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Filterable System Audit Logs */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">System Audit Logs</h2>
            <p className="text-xs text-slate-400">
              Full visibility into token refreshes, task dispatches, guardrail blocks,
              and errors.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter logs..."
                className="rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white focus:border-reddit-orange focus:outline-none"
              />
            </div>

            {(["all", "info", "warn", "error"] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLogLevel(lvl)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium capitalize transition ${
                  logLevel === lvl
                    ? "bg-reddit-orange text-white"
                    : "border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 max-h-96 space-y-2 overflow-y-auto pr-1">
          {filteredLogs.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No audit log entries match your filter.
            </p>
          ) : (
            filteredLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      log.level === "error"
                        ? "bg-rose-500"
                        : log.level === "warn"
                          ? "bg-amber-400"
                          : "bg-emerald-400"
                    }`}
                  />
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                    {log.action}
                  </span>
                  <span className="text-slate-200">{log.message}</span>
                </div>
                <span className="text-[11px] text-slate-500">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
