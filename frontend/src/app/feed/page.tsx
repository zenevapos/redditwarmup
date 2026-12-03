"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { DashboardState, RedditFeedPost, SubredditRule } from "@/lib/types";
import {
  ArrowUpRight,
  BookOpen,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  ThumbsUp,
} from "lucide-react";

export default function FeedPage() {
  const [dash, setDash] = useState<DashboardState | null>(null);
  const [subreddit, setSubreddit] = useState("");
  const [sort, setSort] = useState<"hot" | "new" | "rising">("hot");
  const [posts, setPosts] = useState<RedditFeedPost[]>([]);
  const [rules, setRules] = useState<SubredditRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchingFeed, setFetchingFeed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFeed = useCallback(
    async (sub: string, s: "hot" | "new" | "rising") => {
      if (!sub) return;
      setFetchingFeed(true);
      setError(null);
      try {
        const res = await api.getSubredditFeed(sub, s);
        setPosts(res.posts);
        setRules(res.rules);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load feed.");
      } finally {
        setFetchingFeed(false);
      }
    },
    []
  );

  useEffect(() => {
    api
      .getDashboardState()
      .then((res) => {
        setDash(res);
        const firstSub = res.config?.targetSubreddits?.[0] || "";
        setSubreddit(firstSub);
        if (firstSub) {
          loadFeed(firstSub, "hot");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load state.");
      })
      .finally(() => setLoading(false));
  }, [loadFeed]);

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-slate-400">
        Loading read-only feed...
      </div>
    );
  }

  if (!dash?.configured) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-300">
        Connect your Reddit account in{" "}
        <Link href="/setup" className="text-reddit-orange underline">
          Setup
        </Link>{" "}
        to browse target subreddits.
      </div>
    );
  }

  const targetSubreddits = dash.config?.targetSubreddits ?? [];
  const canComment = Boolean(dash.phase?.canComment);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Read-Only Subreddit Feed
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Ideal for Phase 1 (Days 1–4 read-only warm-up) and finding genuine
            discussions to reply to in Phase 3 (Days 9–14).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={subreddit}
            onChange={(e) => {
              setSubreddit(e.target.value);
              loadFeed(e.target.value, sort);
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
          >
            {targetSubreddits.map((s) => (
              <option key={s} value={s}>
                r/{s}
              </option>
            ))}
          </select>

          <select
            value={sort}
            onChange={(e) => {
              const nextSort = e.target.value as "hot" | "new" | "rising";
              setSort(nextSort);
              loadFeed(subreddit, nextSort);
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
          >
            <option value="hot">Hot</option>
            <option value="new">New</option>
            <option value="rising">Rising</option>
          </select>

          <button
            type="button"
            onClick={() => loadFeed(subreddit, sort)}
            disabled={fetchingFeed}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw
              className={`h-4 w-4 ${fetchingFeed ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-800 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-8">
          {fetchingFeed ? (
            <div className="flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900/50 py-16 text-sm text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Fetching r/{subreddit}...
            </div>
          ) : posts.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
              No posts returned for r/{subreddit}.
            </div>
          ) : (
            posts.map((p) => (
              <div
                key={p.fullname}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-slate-700"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <a
                      href={p.permalink}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-white hover:text-reddit-orange"
                    >
                      {p.title}
                    </a>
                    <p className="mt-1 text-xs text-slate-400">
                      u/{p.author} · {p.numComments} comments ·{" "}
                      <span className="font-mono">{p.fullname}</span>
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-xs font-medium text-slate-200">
                    <ThumbsUp className="h-3 w-3 text-reddit-orange" />
                    {p.score}
                  </span>
                </div>

                {p.selftext && (
                  <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-slate-300">
                    {p.selftext}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <a
                    href={p.permalink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                  >
                    Open on Reddit
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>

                  <Link
                    href={`/scheduler?subreddit=${encodeURIComponent(
                      p.subreddit
                    )}&type=comment&parentFullname=${encodeURIComponent(
                      p.fullname
                    )}&parentTitle=${encodeURIComponent(p.title)}`}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      canComment
                        ? "bg-reddit-orange text-white hover:bg-reddit-orangeHover"
                        : "border border-slate-700 text-slate-400 hover:bg-slate-800"
                    }`}
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    {canComment
                      ? "Draft Helpful Comment"
                      : "Practice Comment (Unlocks Day 9)"}
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Cached Subreddit Rules Sidebar */}
        <div className="lg:col-span-4">
          <div className="sticky top-20 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-reddit-orange" />
              <h2 className="text-sm font-semibold text-white">
                r/{subreddit} Rules ({rules.length})
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Automatically fed into Groq when drafting posts or comments for this
              community.
            </p>
            <div className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto pr-1 text-xs">
              {rules.length === 0 ? (
                <p className="text-slate-500">No rules listed by this subreddit.</p>
              ) : (
                rules.map((r, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2.5"
                  >
                    <p className="font-semibold text-slate-200">
                      {i + 1}. {r.shortName}
                    </p>
                    {r.description && (
                      <p className="mt-1 text-slate-400">{r.description}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
