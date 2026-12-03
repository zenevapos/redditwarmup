"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { DashboardState, ScheduledPostDoc } from "@/lib/types";
import { WarmupPhaseBanner } from "@/components/WarmupPhaseBanner";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  ThumbsUp,
  XCircle,
} from "lucide-react";

const STATUS_BADGE: Record<ScheduledPostDoc["status"], string> = {
  queued: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  dispatching: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  posted: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  removed: "bg-rose-900/40 text-rose-300 border-rose-700/50",
};

export default function DashboardPage() {
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [pausing, setPausing] = useState(false);

  const loadState = useCallback(async () => {
    try {
      setError(null);
      const res = await api.getDashboardState();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const handleSyncKarma = async () => {
    setSyncing(true);
    try {
      await api.syncKarma();
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sync karma.");
    } finally {
      setSyncing(false);
    }
  };

  const handleTogglePause = async (pause: boolean) => {
    setPausing(true);
    try {
      await api.togglePause({ pause, hours: 72 });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update pause state.");
    } finally {
      setPausing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-slate-400">
        Loading RedditWarmup dashboard...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-800/60 bg-rose-950/30 p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 text-rose-400" />
          <div>
            <h2 className="font-semibold text-rose-200">
              Could not connect to Firebase Cloud Functions
            </h2>
            <p className="mt-1 text-sm text-rose-300/90">{error}</p>
            <p className="mt-2 text-xs text-slate-400">
              Verify <code className="text-slate-200">NEXT_PUBLIC_FUNCTIONS_BASE_URL</code> and{" "}
              <code className="text-slate-200">NEXT_PUBLIC_APP_API_SECRET</code> in{" "}
              <code className="text-slate-200">frontend/.env.local</code>, and ensure your Firebase
              emulators or deployed functions are running.
            </p>
            <button
              onClick={loadState}
              className="mt-4 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-700"
            >
              Retry Connection
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!data?.configured || !data.phase) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center">
        <Sparkles className="mx-auto h-10 w-10 text-reddit-orange" />
        <h1 className="mt-4 text-xl font-bold text-white">
          Welcome to RedditWarmup
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Connect your Reddit &ldquo;script&rdquo; app credentials, Groq API key, and target
          subreddits to start your phased account warm-up schedule.
        </p>
        <Link
          href="/setup"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-reddit-orange px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-reddit-orangeHover"
        >
          Go to Setup
          <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  const { safety, posts, activityLogs, config, phase } = data;
  const totalKarma = posts.reduce((acc, p) => acc + (p.karma ?? 0), 0);
  const postedCount = posts.filter((p) => p.status === "posted").length;
  const queuedCount = posts.filter(
    (p) => p.status === "queued" || p.status === "dispatching"
  ).length;

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-800 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* 72-hour auto-pause / manual pause banner */}
      {safety.isPaused && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-700/70 bg-amber-950/40 p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-400" />
            <div>
              <p className="text-sm font-semibold text-amber-200">
                Publishing Queue Paused until{" "}
                {safety.pausedUntil
                  ? new Date(safety.pausedUntil).toLocaleString()
                  : "further notice"}
              </p>
              <p className="text-xs text-amber-300/90">
                {safety.pauseReason || "Safety pause active."}
              </p>
            </div>
          </div>
          <button
            onClick={() => handleTogglePause(false)}
            disabled={pausing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <PlayCircle className="h-4 w-4" />
            Resume Queue
          </button>
        </div>
      )}

      {/* Warm-up phase engine banner */}
      <WarmupPhaseBanner phase={phase} username={config?.redditUsername} />

      {/* Safety guardrails & KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Hourly / Daily Write Budget</p>
          <p className="mt-1.5 text-2xl font-bold text-white">
            {safety.writesLastHour}/{safety.maxWritesPerHour}{" "}
            <span className="text-sm font-normal text-slate-400">hr</span> ·{" "}
            {safety.writesLast24Hours}/{safety.maxWritesPerDay}{" "}
            <span className="text-sm font-normal text-slate-400">day</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Enforced server-side before every publish
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">90/10 Self-Promo Ratio</p>
          <p className="mt-1.5 text-2xl font-bold text-white">
            {Math.round(safety.promotionalRatio * 100)}%{" "}
            <span className="text-sm font-normal text-slate-400">
              ({safety.promotionalPublished}/{safety.totalPublished})
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {phase.canMentionProduct
              ? "Max 10% promotional allowed"
              : "Locked until Day 15"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Total Karma Tracked</p>
          <p className="mt-1.5 flex items-center gap-2 text-2xl font-bold text-white">
            <ThumbsUp className="h-5 w-5 text-reddit-orange" />
            {totalKarma}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across {postedCount} published item{postedCount === 1 ? "" : "s"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Queue & Controls</p>
          <p className="mt-1.5 text-2xl font-bold text-white">
            {queuedCount}{" "}
            <span className="text-sm font-normal text-slate-400">queued</span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              onClick={handleSyncKarma}
              disabled={syncing}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
              Sync Karma
            </button>
            {!safety.isPaused && (
              <button
                onClick={() => handleTogglePause(true)}
                disabled={pausing}
                className="inline-flex items-center gap-1 rounded-md border border-amber-800/70 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-950/40 disabled:opacity-50"
              >
                <PauseCircle className="h-3 w-3" />
                Pause 72h
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Posts & Comments Activity Log */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Post & Comment Activity Log
            </h2>
            <p className="text-xs text-slate-400">
              All queued, published, failed, and removed Reddit actions with live karma
            </p>
          </div>
          <Link
            href="/scheduler"
            className="rounded-lg bg-reddit-orange px-3.5 py-2 text-xs font-semibold text-white hover:bg-reddit-orangeHover"
          >
            + Draft & Schedule
          </Link>
        </div>

        {posts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No posts or comments yet. During Days 1–4, explore your target subreddits in
            the{" "}
            <Link href="/feed" className="text-reddit-orange underline">
              Read-Only Feed
            </Link>
            .
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-950/50 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-5 py-3">Subreddit / Type</th>
                  <th className="px-5 py-3">Title / Excerpt</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Karma</th>
                  <th className="px-5 py-3">Scheduled / Posted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {posts.map((post) => (
                  <tr key={post.id} className="hover:bg-slate-800/30">
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <p className="font-medium text-white">r/{post.subreddit}</p>
                      <p className="text-xs capitalize text-slate-400">
                        {post.type}
                        {post.isPromotional ? " · Promo" : ""}
                      </p>
                    </td>
                    <td className="max-w-md px-5 py-3.5">
                      <p className="truncate font-medium text-slate-100">
                        {post.title || `Comment on ${post.parentFullname}`}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                        {post.body || post.url}
                      </p>
                      {post.errorMessage && (
                        <p className="mt-1 text-xs text-rose-400">
                          {post.errorMessage}
                        </p>
                      )}
                      {post.redditPermalink && (
                        <a
                          href={post.redditPermalink}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-reddit-orange hover:underline"
                        >
                          View on Reddit
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_BADGE[post.status]}`}
                      >
                        {post.status === "posted" && (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {post.status === "queued" && <Clock className="h-3 w-3" />}
                        {(post.status === "failed" || post.status === "removed") && (
                          <XCircle className="h-3 w-3" />
                        )}
                        {post.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      {typeof post.karma === "number" ? (
                        <div>
                          <span className="font-semibold text-white">
                            {post.karma}
                          </span>
                          {typeof post.upvoteRatio === "number" && (
                            <span className="ml-1.5 text-xs text-slate-400">
                              ({Math.round(post.upvoteRatio * 100)}%)
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-xs text-slate-300">
                      <div>
                        {new Date(post.postedAt || post.scheduledAt).toLocaleString()}
                      </div>
                      {post.randomizedExecuteAt && post.status === "dispatching" && (
                        <div className="text-[11px] text-amber-400">
                          Jittered:{" "}
                          {new Date(post.randomizedExecuteAt).toLocaleTimeString()}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* System Event Log */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <h3 className="text-sm font-semibold text-white">Recent System Events</h3>
        <p className="text-xs text-slate-400">
          Token refreshes (every 50m), Cloud Task dispatches, and guardrail checks
        </p>
        <div className="mt-3 space-y-2">
          {activityLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No system events recorded yet.</p>
          ) : (
            activityLogs.slice(0, 12).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/50 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      log.level === "error"
                        ? "bg-rose-500"
                        : log.level === "warn"
                          ? "bg-amber-400"
                          : "bg-emerald-400"
                    }`}
                  />
                  <span className="font-mono text-[11px] text-slate-400">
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
