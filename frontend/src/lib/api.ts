import {
  DashboardState,
  PostType,
  RedditFeedPost,
  ScheduledPostDoc,
  SubredditRule,
  WarmupPhaseInfo,
} from "./types";

const BASE_URL = (
  process.env.NEXT_PUBLIC_FUNCTIONS_BASE_URL ||
  "http://127.0.0.1:5001/your-firebase-project-id/us-central1"
).replace(/\/$/, "");

const API_SECRET = process.env.NEXT_PUBLIC_APP_API_SECRET || "";

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(API_SECRET ? { "X-App-Secret": API_SECRET } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  const res = await fetch(`${BASE_URL}/${endpoint}`, {
    ...options,
    headers,
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    errors?: string[];
  };

  if (!res.ok) {
    const errMsg =
      data.errors && data.errors.length > 0
        ? data.errors.join("\n")
        : data.error || `Request failed with HTTP ${res.status}`;
    throw new Error(errMsg);
  }

  return data as T;
}

export const api = {
  getDashboardState: () => request<DashboardState>("getDashboardState"),

  saveSetup: (payload: {
    redditClientId: string;
    redditClientSecret: string;
    redditUsername: string;
    redditPassword: string;
    groqApiKey: string;
    targetSubreddits: string;
    accountStartDate?: string;
    productName?: string;
    productDescription?: string;
  }) =>
    request<{
      ok: boolean;
      tokenExpiresAt: string;
      rulesCached: Record<string, number>;
      phase: WarmupPhaseInfo;
    }>("saveSetup", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getSubredditFeed: (subreddit: string, sort: "hot" | "new" | "rising" = "hot") =>
    request<{
      subreddit: string;
      sort: string;
      posts: RedditFeedPost[];
      rules: SubredditRule[];
    }>(
      `getSubredditFeed?subreddit=${encodeURIComponent(subreddit)}&sort=${encodeURIComponent(sort)}`
    ),

  draftWithGroq: (payload: {
    subreddit: string;
    topic: string;
    type: PostType;
    isPromotional?: boolean;
    scheduledAt?: string;
    parentPostTitle?: string;
    parentPostBody?: string;
  }) =>
    request<{
      title: string;
      body: string;
      model: string;
      phaseNotice: string;
      rulesUsedCount: number;
      phase: WarmupPhaseInfo;
    }>("draftWithGroq", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  schedulePost: (payload: {
    subreddit: string;
    type: PostType;
    title: string;
    body: string;
    url?: string;
    parentFullname?: string;
    isPromotional: boolean;
    scheduledAt: string;
  }) =>
    request<{ ok: boolean; post: ScheduledPostDoc }>("schedulePost", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deletePost: (id: string) =>
    request<{ ok: boolean; deletedId: string }>(
      `deletePost?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    ),

  togglePause: (payload: { pause: boolean; hours?: number; reason?: string }) =>
    request<{ ok: boolean }>("togglePause", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  syncKarma: () =>
    request<{
      ok: boolean;
      checked: number;
      autoPaused: boolean;
      pauseReason: string | null;
    }>("syncKarma", { method: "POST" }),

  refreshTokenNow: () =>
    request<{
      ok: boolean;
      expiresAt: string;
      method: string;
    }>("refreshTokenNow", { method: "POST" }),
};
