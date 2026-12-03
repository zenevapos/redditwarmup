"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { DashboardState, PostType, SubredditRule } from "@/lib/types";
import { SchedulerCalendar } from "@/components/SchedulerCalendar";
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
} from "lucide-react";

function toLocalDatetimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function SchedulerContent() {
  const searchParams = useSearchParams();
  const [state, setState] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(true);

  // Composer form state
  const [subreddit, setSubreddit] = useState("");
  const [type, setType] = useState<PostType>("text");
  const [topic, setTopic] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [parentFullname, setParentFullname] = useState("");
  const [parentPostTitle, setParentPostTitle] = useState("");
  const [isPromotional, setIsPromotional] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(() =>
    toLocalDatetimeInputValue(new Date(Date.now() + 60 * 60 * 1000))
  );

  // UI state
  const [drafting, setDrafting] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(false);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await api.getDashboardState();
      setState(res);
      if (res.config?.targetSubreddits?.length && !subreddit) {
        const paramSub = searchParams.get("subreddit");
        setSubreddit(paramSub || res.config.targetSubreddits[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load state.");
    } finally {
      setLoading(false);
    }
  }, [searchParams, subreddit]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Prefill from Read-Only Feed "Draft Helpful Comment" link
  useEffect(() => {
    const qSub = searchParams.get("subreddit");
    const qType = searchParams.get("type") as PostType | null;
    const qParent = searchParams.get("parentFullname");
    const qParentTitle = searchParams.get("parentTitle");
    if (qSub) setSubreddit(qSub);
    if (qType === "text" || qType === "link" || qType === "comment") {
      setType(qType);
    }
    if (qParent) setParentFullname(qParent);
    if (qParentTitle) {
      setParentPostTitle(qParentTitle);
      setTopic(`Helpful reply to: ${qParentTitle}`);
    }
  }, [searchParams]);

  const currentSubredditRules: SubredditRule[] = useMemo(() => {
    if (!state?.subreddits || !subreddit) return [];
    const found = state.subreddits.find(
      (s) => s.name.toLowerCase() === subreddit.toLowerCase()
    );
    return found?.rules ?? [];
  }, [state, subreddit]);

  const filteredPosts = useMemo(() => {
    if (!state?.posts) return [];
    if (!selectedDateKey) return state.posts;
    return state.posts.filter((p) => {
      const d = new Date(p.scheduledAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(d.getDate()).padStart(2, "0")}`;
      return key === selectedDateKey;
    });
  }, [state, selectedDateKey]);

  const handleDraftWithGroq = async () => {
    if (!subreddit || !topic.trim()) {
      setError("Select a subreddit and enter a topic before drafting with Groq.");
      return;
    }
    setDrafting(true);
    setError(null);
    setDraftNotice(null);
    try {
      const draft = await api.draftWithGroq({
        subreddit,
        topic,
        type,
        isPromotional,
        scheduledAt: new Date(scheduledAt).toISOString(),
        parentPostTitle: parentPostTitle || undefined,
      });
      if (type !== "comment") {
        setTitle(draft.title);
      }
      setBody(draft.body);
      setDraftNotice(
        `${draft.phaseNotice} Generated with ${draft.model} using ${draft.rulesUsedCount} cached subreddit rule(s). Review and edit below before scheduling.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Groq drafting failed.");
    } finally {
      setDrafting(false);
    }
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      await api.schedulePost({
        subreddit,
        type,
        title: type === "comment" ? "" : title,
        body,
        url: type === "link" ? url : undefined,
        parentFullname: type === "comment" ? parentFullname : undefined,
        isPromotional,
        scheduledAt: new Date(scheduledAt).toISOString(),
      });
      setSuccess(
        `Queued ${type} for r/${subreddit}. Cloud Tasks will publish it within ±10 minutes of ${new Date(
          scheduledAt
        ).toLocaleString()}.`
      );
      setTitle("");
      setBody("");
      setUrl("");
      setTopic("");
      setParentFullname("");
      setParentPostTitle("");
      setDraftNotice(null);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule post.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deletePost(id);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete item.");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-slate-400">
        Loading scheduler...
      </div>
    );
  }

  if (!state?.configured || !state.phase) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center">
        <p className="text-sm text-slate-300">
          Complete the{" "}
          <Link href="/setup" className="text-reddit-orange underline">
            Setup screen
          </Link>{" "}
          first to draft and schedule posts.
        </p>
      </div>
    );
  }

  const phase = state.phase;
  const targetSubreddits = state.config?.targetSubreddits ?? [];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: AI Drafter + Composer */}
      <div className="space-y-4 lg:col-span-7">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-bold text-white">
                AI Draft & Post Scheduler
              </h1>
              <p className="text-xs text-slate-400">
                Phase {phase.phase} ({phase.name}, Day {phase.dayNumber}) · Drafted
                with Groq Llama 3.3 70B
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRules((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              <BookOpen className="h-3.5 w-3.5" />
              r/{subreddit || "..."} Rules ({currentSubredditRules.length})
            </button>
          </div>

          {showRules && (
            <div className="mt-4 max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
              {currentSubredditRules.length === 0 ? (
                <p className="text-slate-500">
                  No cached rules yet. Visit the Read-Only Feed to refresh rules for
                  this subreddit.
                </p>
              ) : (
                currentSubredditRules.map((r, i) => (
                  <div key={i}>
                    <span className="font-semibold text-slate-200">
                      {i + 1}. {r.shortName}
                    </span>
                    {r.description && (
                      <p className="text-slate-400">{r.description}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-800 bg-rose-950/50 px-3.5 py-3 text-xs text-rose-200 whitespace-pre-line">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="mt-4 rounded-lg border border-emerald-800 bg-emerald-950/50 px-3.5 py-3 text-xs text-emerald-200">
              {success}
            </div>
          )}

          <form onSubmit={handleSchedule} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Target Subreddit
                </label>
                <select
                  value={subreddit}
                  onChange={(e) => setSubreddit(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
                >
                  {targetSubreddits.map((s) => (
                    <option key={s} value={s}>
                      r/{s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Action Type
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "text", label: "Text", allowed: phase.canPostText },
                      { id: "link", label: "Link", allowed: phase.canPostLink },
                      {
                        id: "comment",
                        label: "Comment",
                        allowed: phase.canComment,
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setType(opt.id)}
                      className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium transition ${
                        type === opt.id
                          ? "border-reddit-orange bg-reddit-orange/15 text-white"
                          : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      {!opt.allowed && <Lock className="h-3 w-3 text-slate-500" />}
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Groq AI Drafter Box */}
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <label className="block text-xs font-medium text-slate-300">
                Topic / Angle for Groq AI Draft
              </label>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder={
                    type === "comment"
                      ? "e.g. Share a practical tip for debugging webhook retries"
                      : "e.g. Lessons learned from cold-starting a B2B community"
                  }
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleDraftWithGroq}
                  disabled={drafting}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {drafting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {drafting ? "Drafting..." : "Draft post"}
                </button>
              </div>
              {draftNotice && (
                <p className="mt-2 text-xs text-indigo-300">{draftNotice}</p>
              )}
            </div>

            {type === "comment" ? (
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Parent Post Fullname (e.g. t3_abc123) *
                </label>
                <input
                  type="text"
                  required
                  value={parentFullname}
                  onChange={(e) => setParentFullname(e.target.value)}
                  placeholder="t3_..."
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Tip: pick a real thread from the{" "}
                  <Link href="/feed" className="text-reddit-orange underline">
                    Read-Only Feed
                  </Link>{" "}
                  to auto-fill this.
                </p>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Post Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Natural, non-clickbait Reddit title"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
                />
              </div>
            )}

            {type === "link" && (
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Link URL (Day 15+ only) *
                </label>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300">
                {type === "comment"
                  ? "Comment Body (Editable) *"
                  : "Post Body (Editable)"}
              </label>
              <textarea
                rows={7}
                required={type !== "link"}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write or refine your Groq-generated draft here..."
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm leading-relaxed text-white focus:border-reddit-orange focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Scheduled Date & Time *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Published with randomized ±10 min delay via Cloud Tasks
                </p>
              </div>

              <div className="flex items-center">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={isPromotional}
                    onChange={(e) => setIsPromotional(e.target.checked)}
                    disabled={!phase.canMentionProduct}
                    className="mt-0.5 rounded border-slate-600"
                  />
                  <div>
                    <span className="font-medium text-slate-200">
                      Includes Product Mention (90/10 Rule)
                    </span>
                    <p className="text-[11px] text-slate-400">
                      {phase.canMentionProduct
                        ? "Allowed up to 10% of total published posts/comments."
                        : "Locked until Day 15."}
                    </p>
                  </div>
                </label>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-reddit-orange px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-reddit-orangeHover disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CalendarClock className="h-4 w-4" />
                )}
                {submitting ? "Validating & Queuing..." : "Queue for Publishing"}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Right: Calendar + Queue List */}
      <div className="space-y-4 lg:col-span-5">
        <SchedulerCalendar
          posts={state.posts}
          selectedDateKey={selectedDateKey}
          onSelectDateKey={setSelectedDateKey}
        />

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              {selectedDateKey ? `Queue for ${selectedDateKey}` : "Scheduled Queue"}
            </h3>
            <span className="text-xs text-slate-400">
              {filteredPosts.length} item{filteredPosts.length === 1 ? "" : "s"}
            </span>
          </div>

          {filteredPosts.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No scheduled items in this view.
            </p>
          ) : (
            <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
              {filteredPosts.map((post) => (
                <div
                  key={post.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-reddit-orange">
                        r/{post.subreddit}
                      </span>{" "}
                      <span className="text-slate-400">· {post.type}</span>
                      <p className="mt-0.5 truncate font-medium text-white">
                        {post.title || `Comment on ${post.parentFullname}`}
                      </p>
                    </div>
                    {post.status !== "posted" && (
                      <button
                        type="button"
                        onClick={() => handleDelete(post.id)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                        title="Remove from queue"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{new Date(post.scheduledAt).toLocaleString()}</span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 capitalize text-slate-200">
                      {post.status}
                    </span>
                  </div>
                  {post.errorMessage && (
                    <p className="mt-1.5 text-[11px] text-rose-400">
                      {post.errorMessage}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SchedulerPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-slate-400">
          Loading scheduler...
        </div>
      }
    >
      <SchedulerContent />
    </Suspense>
  );
}
