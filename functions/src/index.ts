import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import * as logger from "firebase-functions/logger";
import { db, COLLECTIONS, DOC_IDS, logActivity } from "./firebase";
import {
  computeContentHash,
  encryptSecret,
  normalizeContent,
} from "./crypto";
import { applyCorsAndAuth, sendError } from "./http";
import {
  authenticateWithPasswordGrant,
  fetchSubredditPosts,
  fetchSubredditRules,
  fetchThingsStatus,
  refreshStoredRedditToken,
  submitRedditComment,
  submitRedditPost,
} from "./reddit";
import { generateGroqDraft } from "./groq";
import { computeRandomizedExecuteTime, enqueuePublishTask } from "./tasks";
import {
  AUTO_PAUSE_HOURS,
  computeSafetyMetrics,
  getWarmupPhase,
  shouldTriggerAutoPause,
  validatePostGuardrails,
} from "./warmup";
import {
  ActivityLogEntry,
  EncryptedSecretsDoc,
  PostType,
  PublicAccountConfig,
  ScheduledPostDoc,
  SubredditDoc,
  SystemStateDoc,
} from "./types";

const REGION = "us-central1";
const MAX_TASK_RETRIES = 3;

async function getAccountConfig(): Promise<PublicAccountConfig | null> {
  const snap = await db
    .collection(COLLECTIONS.CONFIG)
    .doc(DOC_IDS.ACCOUNT)
    .get();
  if (!snap.exists) return null;
  return snap.data() as PublicAccountConfig;
}

async function getSystemState(): Promise<SystemStateDoc | null> {
  const snap = await db.collection(COLLECTIONS.SYSTEM).doc(DOC_IDS.STATE).get();
  if (!snap.exists) return null;
  return snap.data() as SystemStateDoc;
}

async function getAllPosts(): Promise<ScheduledPostDoc[]> {
  const snap = await db
    .collection(COLLECTIONS.POSTS)
    .orderBy("scheduledAt", "desc")
    .get();
  return snap.docs.map((d) => d.data() as ScheduledPostDoc);
}

// ============================================================================
// 1. SCHEDULED: Refresh Reddit OAuth2 access token every 50 minutes
// ============================================================================
export const refreshRedditToken = onSchedule(
  {
    schedule: "every 50 minutes",
    region: REGION,
    timeZone: "Etc/UTC",
    retryCount: 2,
  },
  async () => {
    const config = await getAccountConfig();
    if (!config?.configured) {
      logger.info("refreshRedditToken: Account not configured yet; skipping.");
      return;
    }

    try {
      const result = await refreshStoredRedditToken();
      await logActivity(
        "token_refresh",
        "info",
        `Refreshed Reddit OAuth2 token via ${result.method}. Expires at ${result.expiresAt}.`
      );
      logger.info("Reddit token refreshed", result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await logActivity(
        "token_refresh",
        "error",
        `Token refresh failed: ${msg}`
      );
      logger.error("Token refresh failed", err);
      throw err;
    }
  }
);

// ============================================================================
// 2. SCHEDULED: Query due queued posts every minute & dispatch to Cloud Tasks
//    with randomized ±10 minute delays
// ============================================================================
export const dispatchDuePosts = onSchedule(
  {
    schedule: "every 1 minutes",
    region: REGION,
    timeZone: "Etc/UTC",
  },
  async () => {
    const config = await getAccountConfig();
    if (!config?.configured) return;

    const systemState = await getSystemState();
    const now = new Date();
    if (
      systemState?.pausedUntil &&
      new Date(systemState.pausedUntil).getTime() > now.getTime()
    ) {
      logger.info("dispatchDuePosts: Queue is paused; skipping dispatch.", {
        pausedUntil: systemState.pausedUntil,
        reason: systemState.pauseReason,
      });
      return;
    }

    // Look 10 minutes ahead so randomized (-10m..+10m) schedule times can land
    // symmetrically around scheduledAt instead of only after it.
    const lookaheadIso = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

    const dueSnap = await db
      .collection(COLLECTIONS.POSTS)
      .where("status", "==", "queued")
      .where("scheduledAt", "<=", lookaheadIso)
      .orderBy("scheduledAt", "asc")
      .limit(10)
      .get();

    if (dueSnap.empty) return;

    for (const doc of dueSnap.docs) {
      const post = doc.data() as ScheduledPostDoc;
      const executeAt = computeRandomizedExecuteTime(post.scheduledAt, now);

      // Atomically claim the post as "dispatching" to prevent double-enqueue
      const claimed = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(doc.ref);
        if (!fresh.exists) return false;
        const freshData = fresh.data() as ScheduledPostDoc;
        if (freshData.status !== "queued") return false;
        tx.update(doc.ref, {
          status: "dispatching",
          dispatchedAt: now.toISOString(),
          randomizedExecuteAt: executeAt.toISOString(),
          updatedAt: now.toISOString(),
        });
        return true;
      });

      if (!claimed) continue;

      try {
        const task = await enqueuePublishTask({ postId: post.id, executeAt });
        await logActivity(
          "task_dispatched",
          "info",
          `Dispatched "${post.title || "Comment"}" for r/${post.subreddit} to Cloud Tasks (${task.mode}) at randomized time ${executeAt.toISOString()}.`,
          { postId: post.id, subreddit: post.subreddit }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("Failed to enqueue Cloud Task", { postId: post.id, err });
        // Revert to queued so next minute can retry dispatch
        await doc.ref.update({
          status: "queued",
          errorMessage: `Dispatch error: ${msg}`,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }
);

// ============================================================================
// 3. CLOUD TASKS HANDLER: Execute publishing to Reddit with 3x retry backoff
// ============================================================================
export const executePublishTask = onRequest(
  { region: REGION, maxInstances: 5 },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const expectedTaskSecret = process.env.TASKS_HANDLER_SECRET?.trim();
    if (expectedTaskSecret) {
      const provided = (
        req.headers["x-cloud-tasks-secret"] as string | undefined
      )?.trim();
      if (provided !== expectedTaskSecret) {
        res.status(401).json({ error: "Unauthorized task invocation" });
        return;
      }
    }

    const postId = (req.body as { postId?: string })?.postId;
    if (!postId) {
      res.status(400).json({ error: "Missing postId" });
      return;
    }

    const retryHeader = req.headers["x-cloudtasks-taskretrycount"];
    const retryCount = retryHeader ? parseInt(String(retryHeader), 10) || 0 : 0;
    const attemptNumber = retryCount + 1;

    const postRef = db.collection(COLLECTIONS.POSTS).doc(postId);
    const postSnap = await postRef.get();
    if (!postSnap.exists) {
      res.status(200).json({ skipped: true, reason: "Post no longer exists" });
      return;
    }

    const post = postSnap.data() as ScheduledPostDoc;
    if (post.status === "posted" || post.status === "removed") {
      res.status(200).json({ skipped: true, reason: "Already published" });
      return;
    }

    const config = await getAccountConfig();
    if (!config?.configured) {
      await postRef.update({
        status: "failed",
        attempts: attemptNumber,
        errorMessage: "Account is not configured.",
        updatedAt: new Date().toISOString(),
      });
      res.status(200).json({ failed: true, reason: "Not configured" });
      return;
    }

    const [allPosts, systemState] = await Promise.all([
      getAllPosts(),
      getSystemState(),
    ]);

    // Authoritative server-side re-validation right before hitting Reddit API
    const validation = validatePostGuardrails({
      postIdToExclude: post.id,
      subreddit: post.subreddit,
      type: post.type,
      title: post.title,
      body: post.body,
      url: post.url,
      parentFullname: post.parentFullname,
      isPromotional: post.isPromotional,
      contentHash: post.contentHash,
      normalizedText: post.normalizedText,
      targetTime: new Date(),
      accountStartDate: config.accountStartDate,
      existingPosts: allPosts,
      systemState,
      mode: "publish",
    });

    if (!validation.allowed) {
      const reason = validation.errors.join(" ");
      await postRef.update({
        status: "failed",
        attempts: attemptNumber,
        errorMessage: `Blocked by safety guardrail: ${reason}`,
        updatedAt: new Date().toISOString(),
      });
      await logActivity("publish_blocked", "warn", reason, {
        postId: post.id,
        subreddit: post.subreddit,
      });
      // Return 200 so Cloud Tasks does NOT retry a deliberate guardrail block
      res.status(200).json({ blocked: true, reason });
      return;
    }

    try {
      const submitResult =
        post.type === "comment"
          ? await submitRedditComment({
              parentFullname: post.parentFullname!,
              body: post.body,
            })
          : await submitRedditPost({
              subreddit: post.subreddit,
              type: post.type,
              title: post.title,
              body: post.body,
              url: post.url,
            });

      const postedAt = new Date().toISOString();
      await postRef.update({
        status: "posted",
        attempts: attemptNumber,
        postedAt,
        redditId: submitResult.redditId,
        redditFullname: submitResult.redditFullname,
        redditPermalink: submitResult.redditPermalink,
        karma: 1,
        errorMessage: "",
        updatedAt: postedAt,
      });

      await logActivity(
        "post_published",
        "info",
        `Published ${post.type} to r/${post.subreddit} (${submitResult.redditFullname}).`,
        { postId: post.id, subreddit: post.subreddit }
      );

      res.status(200).json({ ok: true, ...submitResult });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("Reddit publish attempt failed", {
        postId: post.id,
        attemptNumber,
        msg,
      });

      if (attemptNumber >= MAX_TASK_RETRIES) {
        await postRef.update({
          status: "failed",
          attempts: attemptNumber,
          errorMessage: `Failed after ${attemptNumber} attempts: ${msg}`,
          updatedAt: new Date().toISOString(),
        });
        await logActivity(
          "publish_failed",
          "error",
          `Failed to publish to r/${post.subreddit} after ${attemptNumber} attempts: ${msg}`,
          { postId: post.id, subreddit: post.subreddit }
        );
        // Return 200 to stop Cloud Tasks from retrying beyond 3 attempts
        res.status(200).json({ failed: true, attempts: attemptNumber, error: msg });
        return;
      }

      // Record intermediate attempt and return 500 so Cloud Tasks retries with exponential backoff
      await postRef.update({
        attempts: attemptNumber,
        errorMessage: `Attempt ${attemptNumber} failed (retrying): ${msg}`,
        updatedAt: new Date().toISOString(),
      });
      res.status(500).json({ retrying: true, attemptNumber, error: msg });
    }
  }
);

// ============================================================================
// 4. SCHEDULED: Monitor published posts for karma, heavy downvotes, or removal
//    Auto-pauses queue for 72 hours if heavy downvotes or removal detected
// ============================================================================
async function runPostMonitoring(): Promise<{
  checked: number;
  autoPaused: boolean;
  pauseReason: string | null;
}> {
  const config = await getAccountConfig();
  if (!config?.configured) {
    return { checked: 0, autoPaused: false, pauseReason: null };
  }

  const postedSnap = await db
    .collection(COLLECTIONS.POSTS)
    .where("status", "==", "posted")
    .orderBy("postedAt", "desc")
    .limit(50)
    .get();

  if (postedSnap.empty) {
    return { checked: 0, autoPaused: false, pauseReason: null };
  }

  const posts = postedSnap.docs
    .map((d) => d.data() as ScheduledPostDoc)
    .filter((p) => Boolean(p.redditFullname));

  const fullnames = posts.map((p) => p.redditFullname!);
  const statusMap = await fetchThingsStatus(fullnames);
  const nowIso = new Date().toISOString();

  let triggeredReason: string | null = null;

  for (const post of posts) {
    const info = statusMap.get(post.redditFullname!);
    if (!info) continue;

    const pauseCheck = shouldTriggerAutoPause({
      score: info.score,
      upvoteRatio: info.upvoteRatio,
      removedByCategory: info.removedByCategory,
      bannedBy: info.bannedBy,
      selftext: info.selftext,
    });

    const isRemoved = Boolean(
      info.removedByCategory || info.bannedBy || info.selftext === "[removed]"
    );

    await db
      .collection(COLLECTIONS.POSTS)
      .doc(post.id)
      .update({
        karma: info.score,
        ...(typeof info.upvoteRatio === "number"
          ? { upvoteRatio: info.upvoteRatio }
          : {}),
        ...(typeof info.numComments === "number"
          ? { numComments: info.numComments }
          : {}),
        removed: isRemoved,
        ...(isRemoved
          ? {
              status: "removed",
              removedReason: info.removedByCategory ?? "Removed by moderator/filter",
            }
          : {}),
        ...(info.permalink ? { redditPermalink: info.permalink } : {}),
        lastCheckedAt: nowIso,
        updatedAt: nowIso,
      });

    if (pauseCheck.trigger && !triggeredReason) {
      triggeredReason = `[r/${post.subreddit}] ${pauseCheck.reason}`;
    }
  }

  if (triggeredReason) {
    const pausedUntil = new Date(
      Date.now() + AUTO_PAUSE_HOURS * 60 * 60 * 1000
    ).toISOString();

    const stateDoc: SystemStateDoc = {
      pausedUntil,
      pauseReason: triggeredReason,
      pausedManually: false,
      updatedAt: nowIso,
    };

    await db.collection(COLLECTIONS.SYSTEM).doc(DOC_IDS.STATE).set(stateDoc);
    await logActivity("auto_pause_triggered", "error", triggeredReason);
    return { checked: posts.length, autoPaused: true, pauseReason: triggeredReason };
  }

  return { checked: posts.length, autoPaused: false, pauseReason: null };
}

export const monitorPublishedPosts = onSchedule(
  {
    schedule: "every 30 minutes",
    region: REGION,
    timeZone: "Etc/UTC",
  },
  async () => {
    try {
      const result = await runPostMonitoring();
      logger.info("monitorPublishedPosts completed", result);
    } catch (err) {
      logger.error("monitorPublishedPosts failed", err);
    }
  }
);

// ============================================================================
// 5. HTTP API: Save Setup & Authenticate with Reddit OAuth2 Password Grant
// ============================================================================
export const saveSetup = onRequest({ region: REGION }, async (req, res) => {
  if (!applyCorsAndAuth(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST required" });
    return;
  }

  try {
    const body = req.body as {
      redditClientId?: string;
      redditClientSecret?: string;
      redditUsername?: string;
      redditPassword?: string;
      groqApiKey?: string;
      targetSubreddits?: string[] | string;
      accountStartDate?: string;
      productName?: string;
      productDescription?: string;
    };

    const redditClientId = body.redditClientId?.trim();
    const redditClientSecret = body.redditClientSecret?.trim();
    const redditUsername = body.redditUsername?.trim().replace(/^u\//i, "");
    const redditPassword = body.redditPassword;
    const groqApiKey = body.groqApiKey?.trim() || process.env.GROQ_API_KEY?.trim() || "";

    if (
      !redditClientId ||
      !redditClientSecret ||
      !redditUsername ||
      !redditPassword
    ) {
      res.status(400).json({
        error:
          "Reddit client ID, client secret, username, and password are required (BYOK).",
      });
      return;
    }

    if (!groqApiKey) {
      res.status(400).json({
        error:
          "Groq API key is required (enter your own BYOK key or configure GROQ_API_KEY on the server).",
      });
      return;
    }

    const rawSubs = Array.isArray(body.targetSubreddits)
      ? body.targetSubreddits
      : typeof body.targetSubreddits === "string"
        ? body.targetSubreddits.split(",")
        : [];
    const targetSubreddits = Array.from(
      new Set(
        rawSubs
          .map((s) => s.trim().replace(/^r\//i, ""))
          .filter(Boolean)
      )
    );

    if (targetSubreddits.length === 0) {
      res.status(400).json({ error: "Enter at least one target subreddit." });
      return;
    }

    // 1. Authenticate with Reddit via OAuth2 password grant first to verify credentials
    const authResult = await authenticateWithPasswordGrant({
      clientId: redditClientId,
      clientSecret: redditClientSecret,
      username: redditUsername,
      password: redditPassword,
    });

    const nowIso = new Date().toISOString();
    const existingConfig = await getAccountConfig();
    const accountStartDate =
      body.accountStartDate && !Number.isNaN(Date.parse(body.accountStartDate))
        ? new Date(body.accountStartDate).toISOString()
        : existingConfig?.accountStartDate ?? nowIso;

    // 2. Store encrypted credentials in restricted secrets collection
    const secretsDoc: EncryptedSecretsDoc = {
      redditClientId: encryptSecret(redditClientId),
      redditClientSecret: encryptSecret(redditClientSecret),
      redditUsername,
      redditPassword: encryptSecret(redditPassword),
      groqApiKey: encryptSecret(groqApiKey),
      updatedAt: nowIso,
    };
    await db
      .collection(COLLECTIONS.SECRETS)
      .doc(DOC_IDS.CREDENTIALS)
      .set(secretsDoc);

    // 3. Store public account config
    const publicConfig: PublicAccountConfig = {
      configured: true,
      redditUsername,
      targetSubreddits,
      accountStartDate,
      productName: body.productName?.trim() || "",
      productDescription: body.productDescription?.trim() || "",
      hasGroqKey: true,
      tokenExpiresAt: authResult.expiresAt,
      lastTokenRefreshAt: nowIso,
    };
    await db
      .collection(COLLECTIONS.CONFIG)
      .doc(DOC_IDS.ACCOUNT)
      .set(publicConfig, { merge: true });

    // 4. Fetch & cache subreddit rules for AI drafting
    const rulesSummary: Record<string, number> = {};
    for (const sub of targetSubreddits) {
      try {
        const rules = await fetchSubredditRules(sub);
        const subDoc: SubredditDoc = {
          name: sub,
          rules,
          updatedAt: nowIso,
        };
        await db
          .collection(COLLECTIONS.SUBREDDITS)
          .doc(sub.toLowerCase())
          .set(subDoc);
        rulesSummary[sub] = rules.length;
      } catch {
        rulesSummary[sub] = 0;
      }
    }

    await logActivity(
      "setup_saved",
      "info",
      `Connected Reddit account u/${redditUsername} with ${targetSubreddits.length} target subreddit(s). Token expires ${authResult.expiresAt}.`
    );

    res.status(200).json({
      ok: true,
      config: publicConfig,
      phase: getWarmupPhase(accountStartDate),
      rulesCached: rulesSummary,
      tokenExpiresAt: authResult.expiresAt,
    });
  } catch (err) {
    sendError(res, 400, err);
  }
});

// ============================================================================
// 6. HTTP API: Dashboard state (config, phase, safety metrics, subreddits, logs)
// ============================================================================
export const getDashboardState = onRequest(
  { region: REGION },
  async (req, res) => {
    if (!applyCorsAndAuth(req, res)) return;
    try {
      const [config, systemState, posts, subsSnap, logsSnap] = await Promise.all([
        getAccountConfig(),
        getSystemState(),
        getAllPosts(),
        db.collection(COLLECTIONS.SUBREDDITS).get(),
        db
          .collection(COLLECTIONS.ACTIVITY_LOGS)
          .orderBy("createdAt", "desc")
          .limit(30)
          .get(),
      ]);

      const phase = config?.accountStartDate
        ? getWarmupPhase(config.accountStartDate)
        : null;
      const safety = computeSafetyMetrics(posts, systemState);
      const subreddits = subsSnap.docs.map((d) => d.data() as SubredditDoc);
      const activityLogs = logsSnap.docs.map((d) => d.data() as ActivityLogEntry);

      res.status(200).json({
        configured: Boolean(config?.configured),
        config,
        phase,
        safety,
        subreddits,
        posts,
        activityLogs,
      });
    } catch (err) {
      sendError(res, 500, err);
    }
  }
);

// ============================================================================
// 7. HTTP API: Read-only subreddit feed (Days 1–4 browsing & Days 9–14 comment targets)
// ============================================================================
export const getSubredditFeed = onRequest(
  { region: REGION },
  async (req, res) => {
    if (!applyCorsAndAuth(req, res)) return;
    try {
      const subreddit = String(req.query.subreddit || "").trim();
      const sort = (String(req.query.sort || "hot") as "hot" | "new" | "rising");
      if (!subreddit) {
        res.status(400).json({ error: "Query parameter 'subreddit' is required." });
        return;
      }

      const [feed, rules] = await Promise.all([
        fetchSubredditPosts(subreddit, sort, 15),
        fetchSubredditRules(subreddit),
      ]);

      // Refresh cached rules
      await db
        .collection(COLLECTIONS.SUBREDDITS)
        .doc(subreddit.replace(/^r\//i, "").toLowerCase())
        .set({
          name: subreddit.replace(/^r\//i, ""),
          rules,
          updatedAt: new Date().toISOString(),
        });

      res.status(200).json({ subreddit, sort, posts: feed, rules });
    } catch (err) {
      sendError(res, 400, err);
    }
  }
);

// ============================================================================
// 8. HTTP API: AI Drafting with Groq (llama-3.3-70b-versatile)
// ============================================================================
export const draftWithGroq = onRequest({ region: REGION }, async (req, res) => {
  if (!applyCorsAndAuth(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST required" });
    return;
  }

  try {
    const config = await getAccountConfig();
    if (!config?.configured) {
      res.status(400).json({ error: "Complete Setup first before drafting." });
      return;
    }

    const body = req.body as {
      subreddit?: string;
      topic?: string;
      type?: PostType;
      isPromotional?: boolean;
      scheduledAt?: string;
      parentPostTitle?: string;
      parentPostBody?: string;
    };

    const subreddit = body.subreddit?.trim().replace(/^r\//i, "");
    const topic = body.topic?.trim();
    const type: PostType = body.type || "text";

    if (!subreddit || !topic) {
      res.status(400).json({ error: "Subreddit and topic are required." });
      return;
    }

    const targetDate = body.scheduledAt ? new Date(body.scheduledAt) : new Date();
    const phase = getWarmupPhase(config.accountStartDate, targetDate);

    // Load cached subreddit rules (or fetch live if missing)
    const subDocSnap = await db
      .collection(COLLECTIONS.SUBREDDITS)
      .doc(subreddit.toLowerCase())
      .get();
    let rules = subDocSnap.exists
      ? (subDocSnap.data() as SubredditDoc).rules
      : [];
    if (rules.length === 0) {
      rules = await fetchSubredditRules(subreddit);
      await db
        .collection(COLLECTIONS.SUBREDDITS)
        .doc(subreddit.toLowerCase())
        .set({
          name: subreddit,
          rules,
          updatedAt: new Date().toISOString(),
        });
    }

    const draft = await generateGroqDraft({
      subreddit,
      topic,
      type,
      rules,
      phase,
      isPromotional: Boolean(body.isPromotional),
      productName: config.productName,
      productDescription: config.productDescription,
      parentPostTitle: body.parentPostTitle,
      parentPostBody: body.parentPostBody,
    });

    res.status(200).json({
      ...draft,
      rulesUsedCount: rules.length,
      phase,
    });
  } catch (err) {
    sendError(res, 400, err);
  }
});

// ============================================================================
// 9. HTTP API: Schedule a new post or comment (with warm-up & safety gating)
// ============================================================================
export const schedulePost = onRequest({ region: REGION }, async (req, res) => {
  if (!applyCorsAndAuth(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST required" });
    return;
  }

  try {
    const config = await getAccountConfig();
    if (!config?.configured) {
      res.status(400).json({ error: "Complete Setup first before scheduling." });
      return;
    }

    const body = req.body as {
      subreddit?: string;
      type?: PostType;
      title?: string;
      body?: string;
      url?: string;
      parentFullname?: string;
      isPromotional?: boolean;
      scheduledAt?: string;
    };

    const subreddit = body.subreddit?.trim().replace(/^r\//i, "");
    const type: PostType = body.type || "text";
    const title = (body.title ?? "").trim();
    const postBody = (body.body ?? "").trim();
    const url = body.url?.trim();
    const parentFullname = body.parentFullname?.trim();
    const isPromotional = Boolean(body.isPromotional);

    if (!subreddit || !body.scheduledAt) {
      res.status(400).json({ error: "Subreddit and scheduledAt are required." });
      return;
    }

    const scheduledDate = new Date(body.scheduledAt);
    if (Number.isNaN(scheduledDate.getTime())) {
      res.status(400).json({ error: "Invalid scheduledAt datetime." });
      return;
    }

    const normalizedText = normalizeContent(title, postBody, url);
    const contentHash = computeContentHash(normalizedText);

    const [existingPosts, systemState] = await Promise.all([
      getAllPosts(),
      getSystemState(),
    ]);

    const validation = validatePostGuardrails({
      subreddit,
      type,
      title,
      body: postBody,
      url,
      parentFullname,
      isPromotional,
      contentHash,
      normalizedText,
      targetTime: scheduledDate,
      accountStartDate: config.accountStartDate,
      existingPosts,
      systemState,
      mode: "schedule",
    });

    if (!validation.allowed) {
      res.status(422).json({
        error: validation.errors[0],
        errors: validation.errors,
        phase: validation.phaseAtTarget,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const ref = db.collection(COLLECTIONS.POSTS).doc();
    const newPost: ScheduledPostDoc = {
      id: ref.id,
      subreddit,
      type,
      title,
      body: postBody,
      ...(url ? { url } : {}),
      ...(parentFullname ? { parentFullname } : {}),
      isPromotional,
      scheduledAt: scheduledDate.toISOString(),
      status: "queued",
      attempts: 0,
      contentHash,
      normalizedText,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await ref.set(newPost);
    await logActivity(
      "post_queued",
      "info",
      `Queued ${type} for r/${subreddit} at ${scheduledDate.toISOString()}.`,
      { postId: ref.id, subreddit }
    );

    res.status(201).json({ ok: true, post: newPost });
  } catch (err) {
    sendError(res, 400, err);
  }
});

// ============================================================================
// 10. HTTP API: Delete / Cancel a queued or failed post
// ============================================================================
export const deletePost = onRequest({ region: REGION }, async (req, res) => {
  if (!applyCorsAndAuth(req, res)) return;
  if (req.method !== "DELETE" && req.method !== "POST") {
    res.status(405).json({ error: "DELETE or POST required" });
    return;
  }

  try {
    const postId = String(
      req.query.id || (req.body as { id?: string })?.id || ""
    ).trim();
    if (!postId) {
      res.status(400).json({ error: "Post id is required." });
      return;
    }

    const ref = db.collection(COLLECTIONS.POSTS).doc(postId);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Post not found." });
      return;
    }

    const post = snap.data() as ScheduledPostDoc;
    if (post.status === "posted") {
      res.status(400).json({ error: "Published posts cannot be deleted from the log." });
      return;
    }

    await ref.delete();
    await logActivity(
      "post_deleted",
      "info",
      `Removed ${post.status} ${post.type} for r/${post.subreddit}.`,
      { postId, subreddit: post.subreddit }
    );

    res.status(200).json({ ok: true, deletedId: postId });
  } catch (err) {
    sendError(res, 400, err);
  }
});

// ============================================================================
// 11. HTTP API: Toggle manual pause or resume an auto-paused queue
// ============================================================================
export const togglePause = onRequest({ region: REGION }, async (req, res) => {
  if (!applyCorsAndAuth(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST required" });
    return;
  }

  try {
    const body = req.body as {
      pause?: boolean;
      hours?: number;
      reason?: string;
    };
    const nowIso = new Date().toISOString();

    if (body.pause) {
      const hours = Math.max(1, Math.min(168, body.hours ?? AUTO_PAUSE_HOURS));
      const pausedUntil = new Date(
        Date.now() + hours * 60 * 60 * 1000
      ).toISOString();
      const reason = body.reason?.trim() || `Manually paused for ${hours} hours.`;
      const stateDoc: SystemStateDoc = {
        pausedUntil,
        pauseReason: reason,
        pausedManually: true,
        updatedAt: nowIso,
      };
      await db.collection(COLLECTIONS.SYSTEM).doc(DOC_IDS.STATE).set(stateDoc);
      await logActivity("queue_paused", "warn", reason);
      res.status(200).json({ ok: true, state: stateDoc });
    } else {
      const stateDoc: SystemStateDoc = {
        pausedUntil: null,
        pauseReason: null,
        pausedManually: false,
        updatedAt: nowIso,
      };
      await db.collection(COLLECTIONS.SYSTEM).doc(DOC_IDS.STATE).set(stateDoc);
      await logActivity("queue_resumed", "info", "Publishing queue resumed.");
      res.status(200).json({ ok: true, state: stateDoc });
    }
  } catch (err) {
    sendError(res, 400, err);
  }
});

// ============================================================================
// 12. HTTP API: On-demand karma & removal sync
// ============================================================================
export const syncKarma = onRequest({ region: REGION }, async (req, res) => {
  if (!applyCorsAndAuth(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST required" });
    return;
  }

  try {
    const result = await runPostMonitoring();
    res.status(200).json({ ok: true, ...result });
  } catch (err) {
    sendError(res, 400, err);
  }
});

// ============================================================================
// 13. HTTP API (Admin): Manually trigger Reddit OAuth2 token refresh
// ============================================================================
export const refreshTokenNow = onRequest({ region: REGION }, async (req, res) => {
  if (!applyCorsAndAuth(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST required" });
    return;
  }

  try {
    const result = await refreshStoredRedditToken();
    await logActivity(
      "token_refresh_manual",
      "info",
      `Manual Reddit token refresh succeeded via ${result.method}. Expires at ${result.expiresAt}.`
    );
    res.status(200).json({ ok: true, ...result });
  } catch (err) {
    sendError(res, 400, err);
  }
});
