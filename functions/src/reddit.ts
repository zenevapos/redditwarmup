import { db, COLLECTIONS, DOC_IDS } from "./firebase";
import { decryptSecret, encryptSecret } from "./crypto";
import {
  EncryptedSecretsDoc,
  RedditAuthDoc,
  RedditFeedPost,
  SubredditRule,
} from "./types";

const REDDIT_TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const REDDIT_OAUTH_BASE = "https://oauth.reddit.com";

export interface RedditCredentials {
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
}

export function buildUserAgent(username: string): string {
  return `script:RedditWarmup:v1.0.0 (by /u/${username.replace(/^u\//i, "")})`;
}

export async function loadDecryptedSecrets(): Promise<{
  reddit: RedditCredentials;
  groqApiKey: string;
}> {
  const snap = await db
    .collection(COLLECTIONS.SECRETS)
    .doc(DOC_IDS.CREDENTIALS)
    .get();
  if (!snap.exists) {
    throw new Error(
      "RedditWarmup is not configured yet. Complete the Setup screen first."
    );
  }
  const data = snap.data() as EncryptedSecretsDoc;
  return {
    reddit: {
      clientId: decryptSecret(data.redditClientId),
      clientSecret: decryptSecret(data.redditClientSecret),
      username: data.redditUsername,
      password: decryptSecret(data.redditPassword),
    },
    groqApiKey:
      (data.groqApiKey ? decryptSecret(data.groqApiKey) : "") ||
      process.env.GROQ_API_KEY?.trim() ||
      "",
  };
}

interface RedditTokenResponse {
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

/**
 * Authenticates with Reddit OAuth2 using the "script" app password grant
 * and stores encrypted access (+ optional refresh) tokens with expiry in Firestore.
 */
export async function authenticateWithPasswordGrant(
  creds: RedditCredentials
): Promise<{ expiresAt: string; scope: string; hasRefreshToken: boolean }> {
  const basicAuth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString(
    "base64"
  );
  const body = new URLSearchParams({
    grant_type: "password",
    username: creds.username,
    password: creds.password,
  });

  const response = await fetch(REDDIT_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": buildUserAgent(creds.username),
    },
    body: body.toString(),
  });

  const data = (await response.json()) as RedditTokenResponse;

  if (!response.ok || data.error || !data.access_token) {
    throw new Error(
      `Reddit OAuth2 authentication failed: ${
        data.error_description || data.error || `HTTP ${response.status}`
      }`
    );
  }

  const now = new Date();
  const expiresInSec = data.expires_in ?? 3600;
  const expiresAt = new Date(now.getTime() + expiresInSec * 1000).toISOString();

  const authDoc: RedditAuthDoc = {
    accessToken: encryptSecret(data.access_token),
    ...(data.refresh_token
      ? { refreshToken: encryptSecret(data.refresh_token) }
      : {}),
    tokenType: data.token_type ?? "bearer",
    scope: data.scope ?? "*",
    expiresAt,
    refreshedAt: now.toISOString(),
  };

  await db
    .collection(COLLECTIONS.SECRETS)
    .doc(DOC_IDS.REDDIT_AUTH)
    .set(authDoc, { merge: true });

  await db
    .collection(COLLECTIONS.CONFIG)
    .doc(DOC_IDS.ACCOUNT)
    .set(
      {
        tokenExpiresAt: expiresAt,
        lastTokenRefreshAt: now.toISOString(),
      },
      { merge: true }
    );

  return {
    expiresAt,
    scope: authDoc.scope,
    hasRefreshToken: Boolean(data.refresh_token),
  };
}

/**
 * Refreshes the Reddit OAuth2 access token.
 * Uses refresh_token grant if one was issued; otherwise re-authenticates via script password grant.
 */
export async function refreshStoredRedditToken(): Promise<{
  expiresAt: string;
  method: "refresh_token" | "password_grant";
}> {
  const { reddit } = await loadDecryptedSecrets();
  const authSnap = await db
    .collection(COLLECTIONS.SECRETS)
    .doc(DOC_IDS.REDDIT_AUTH)
    .get();
  const existingAuth = authSnap.exists
    ? (authSnap.data() as RedditAuthDoc)
    : null;

  if (existingAuth?.refreshToken) {
    const basicAuth = Buffer.from(
      `${reddit.clientId}:${reddit.clientSecret}`
    ).toString("base64");
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: decryptSecret(existingAuth.refreshToken),
    });

    const response = await fetch(REDDIT_TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": buildUserAgent(reddit.username),
      },
      body: body.toString(),
    });

    const data = (await response.json()) as RedditTokenResponse;
    if (response.ok && data.access_token && !data.error) {
      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + (data.expires_in ?? 3600) * 1000
      ).toISOString();

      await db
        .collection(COLLECTIONS.SECRETS)
        .doc(DOC_IDS.REDDIT_AUTH)
        .set(
          {
            accessToken: encryptSecret(data.access_token),
            ...(data.refresh_token
              ? { refreshToken: encryptSecret(data.refresh_token) }
              : {}),
            tokenType: data.token_type ?? "bearer",
            scope: data.scope ?? existingAuth.scope,
            expiresAt,
            refreshedAt: now.toISOString(),
          },
          { merge: true }
        );

      await db
        .collection(COLLECTIONS.CONFIG)
        .doc(DOC_IDS.ACCOUNT)
        .set(
          {
            tokenExpiresAt: expiresAt,
            lastTokenRefreshAt: now.toISOString(),
          },
          { merge: true }
        );

      return { expiresAt, method: "refresh_token" };
    }
  }

  const res = await authenticateWithPasswordGrant(reddit);
  return { expiresAt: res.expiresAt, method: "password_grant" };
}

/**
 * Returns a valid Reddit access token + username, refreshing proactively if within 5 minutes of expiry.
 */
export async function getValidRedditAuth(): Promise<{
  accessToken: string;
  username: string;
}> {
  const { reddit } = await loadDecryptedSecrets();
  const authSnap = await db
    .collection(COLLECTIONS.SECRETS)
    .doc(DOC_IDS.REDDIT_AUTH)
    .get();

  if (authSnap.exists) {
    const auth = authSnap.data() as RedditAuthDoc;
    const expiresAtMs = new Date(auth.expiresAt).getTime();
    const fiveMinBuffer = 5 * 60 * 1000;
    if (expiresAtMs - Date.now() > fiveMinBuffer && auth.accessToken) {
      return {
        accessToken: decryptSecret(auth.accessToken),
        username: reddit.username,
      };
    }
  }

  await refreshStoredRedditToken();
  const updatedSnap = await db
    .collection(COLLECTIONS.SECRETS)
    .doc(DOC_IDS.REDDIT_AUTH)
    .get();
  const updated = updatedSnap.data() as RedditAuthDoc;
  return {
    accessToken: decryptSecret(updated.accessToken),
    username: reddit.username,
  };
}

export async function fetchSubredditRules(
  subreddit: string
): Promise<SubredditRule[]> {
  const cleanSub = subreddit.replace(/^r\//i, "").trim();
  const { accessToken, username } = await getValidRedditAuth();

  const res = await fetch(
    `${REDDIT_OAUTH_BASE}/r/${encodeURIComponent(cleanSub)}/about/rules`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": buildUserAgent(username),
      },
    }
  );

  if (!res.ok) {
    return [];
  }

  const json = (await res.json()) as {
    rules?: Array<{
      short_name?: string;
      description?: string;
      kind?: string;
    }>;
  };

  return (json.rules ?? []).map((r) => ({
    shortName: r.short_name ?? "Rule",
    description: r.description ?? "",
    kind: r.kind ?? "all",
  }));
}

export async function fetchSubredditPosts(
  subreddit: string,
  sort: "hot" | "new" | "rising" = "hot",
  limit = 15
): Promise<RedditFeedPost[]> {
  const cleanSub = subreddit.replace(/^r\//i, "").trim();
  const { accessToken, username } = await getValidRedditAuth();

  const res = await fetch(
    `${REDDIT_OAUTH_BASE}/r/${encodeURIComponent(cleanSub)}/${sort}?limit=${Math.min(
      limit,
      25
    )}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": buildUserAgent(username),
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Failed to fetch r/${cleanSub} posts (HTTP ${res.status}): ${errText.slice(0, 200)}`
    );
  }

  const json = (await res.json()) as {
    data?: {
      children?: Array<{
        data: {
          id: string;
          name: string;
          subreddit: string;
          title: string;
          selftext: string;
          author: string;
          score: number;
          num_comments: number;
          permalink: string;
          url: string;
          created_utc: number;
        };
      }>;
    };
  };

  return (json.data?.children ?? []).map(({ data: d }) => ({
    id: d.id,
    fullname: d.name,
    subreddit: d.subreddit,
    title: d.title,
    selftext: d.selftext ?? "",
    author: d.author,
    score: d.score ?? 0,
    numComments: d.num_comments ?? 0,
    permalink: `https://www.reddit.com${d.permalink}`,
    url: d.url,
    createdUtc: d.created_utc,
  }));
}

export interface SubmitResult {
  redditId: string;
  redditFullname: string;
  redditPermalink: string;
}

/**
 * Submits a text or link post to Reddit via https://oauth.reddit.com/api/submit
 */
export async function submitRedditPost(params: {
  subreddit: string;
  type: "text" | "link";
  title: string;
  body?: string;
  url?: string;
}): Promise<SubmitResult> {
  const { accessToken, username } = await getValidRedditAuth();
  const cleanSub = params.subreddit.replace(/^r\//i, "").trim();

  const form = new URLSearchParams({
    api_type: "json",
    sr: cleanSub,
    kind: params.type === "link" ? "link" : "self",
    title: params.title,
    resubmit: "false",
    sendreplies: "true",
  });

  if (params.type === "link" && params.url) {
    form.set("url", params.url);
  } else {
    form.set("text", params.body ?? "");
  }

  const res = await fetch(`${REDDIT_OAUTH_BASE}/api/submit`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": buildUserAgent(username),
    },
    body: form.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Reddit /api/submit HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    json?: {
      errors?: Array<[string, string, string?]>;
      data?: {
        id?: string;
        name?: string;
        url?: string;
      };
    };
  };

  const errors = json.json?.errors ?? [];
  if (errors.length > 0) {
    const formatted = errors.map((e) => `${e[0]}: ${e[1]}`).join("; ");
    throw new Error(`Reddit API error: ${formatted}`);
  }

  const data = json.json?.data;
  if (!data?.id || !data?.name) {
    throw new Error("Reddit /api/submit succeeded without returning post ID.");
  }

  return {
    redditId: data.id,
    redditFullname: data.name,
    redditPermalink: data.url ?? `https://www.reddit.com/comments/${data.id}`,
  };
}

/**
 * Submits a helpful comment reply via https://oauth.reddit.com/api/comment
 */
export async function submitRedditComment(params: {
  parentFullname: string;
  body: string;
}): Promise<SubmitResult> {
  const { accessToken, username } = await getValidRedditAuth();

  const form = new URLSearchParams({
    api_type: "json",
    thing_id: params.parentFullname.trim(),
    text: params.body,
  });

  const res = await fetch(`${REDDIT_OAUTH_BASE}/api/comment`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": buildUserAgent(username),
    },
    body: form.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Reddit /api/comment HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    json?: {
      errors?: Array<[string, string, string?]>;
      data?: {
        things?: Array<{
          data?: {
            id?: string;
            name?: string;
            permalink?: string;
          };
        }>;
      };
    };
  };

  const errors = json.json?.errors ?? [];
  if (errors.length > 0) {
    const formatted = errors.map((e) => `${e[0]}: ${e[1]}`).join("; ");
    throw new Error(`Reddit API error: ${formatted}`);
  }

  const thing = json.json?.data?.things?.[0]?.data;
  if (!thing?.id || !thing?.name) {
    throw new Error("Reddit /api/comment succeeded without returning comment ID.");
  }

  return {
    redditId: thing.id,
    redditFullname: thing.name,
    redditPermalink: thing.permalink
      ? `https://www.reddit.com${thing.permalink}`
      : `https://www.reddit.com`,
  };
}

export interface RedditThingStatus {
  fullname: string;
  score: number;
  upvoteRatio?: number;
  numComments?: number;
  removedByCategory?: string | null;
  bannedBy?: string | null;
  selftext?: string;
  permalink?: string;
}

/**
 * Batch-fetches post/comment karma and removal status via /api/info.
 */
export async function fetchThingsStatus(
  fullnames: string[]
): Promise<Map<string, RedditThingStatus>> {
  const result = new Map<string, RedditThingStatus>();
  if (fullnames.length === 0) return result;

  const { accessToken, username } = await getValidRedditAuth();

  // Reddit /api/info accepts up to 100 fullnames per call
  for (let i = 0; i < fullnames.length; i += 100) {
    const chunk = fullnames.slice(i, i + 100);
    const res = await fetch(
      `${REDDIT_OAUTH_BASE}/api/info?id=${encodeURIComponent(chunk.join(","))}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "User-Agent": buildUserAgent(username),
        },
      }
    );

    if (!res.ok) continue;

    const json = (await res.json()) as {
      data?: {
        children?: Array<{
          data: {
            name: string;
            score?: number;
            upvote_ratio?: number;
            num_comments?: number;
            removed_by_category?: string | null;
            banned_by?: string | null;
            selftext?: string;
            body?: string;
            permalink?: string;
          };
        }>;
      };
    };

    for (const child of json.data?.children ?? []) {
      const d = child.data;
      result.set(d.name, {
        fullname: d.name,
        score: d.score ?? 0,
        upvoteRatio: d.upvote_ratio,
        numComments: d.num_comments,
        removedByCategory: d.removed_by_category ?? null,
        bannedBy: d.banned_by ?? null,
        selftext: d.selftext ?? d.body,
        permalink: d.permalink ? `https://www.reddit.com${d.permalink}` : undefined,
      });
    }
  }

  return result;
}
