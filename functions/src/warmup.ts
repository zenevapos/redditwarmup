import {
  PostType,
  SafetyMetrics,
  ScheduledPostDoc,
  SystemStateDoc,
  WarmupPhaseInfo,
} from "./types";
import { jaccardSimilarity } from "./crypto";

export const MAX_WRITES_PER_HOUR = 1;
export const MAX_WRITES_PER_DAY = 5;
export const AUTO_PAUSE_HOURS = 72;
export const DUPLICATE_SIMILARITY_THRESHOLD = 0.85;

const URL_REGEX = /https?:\/\/[^\s]+|www\.[^\s]+|\b[a-z0-9-]+\.(com|io|ai|co|app|dev|org|net|xyz)\b/i;

/**
 * Computes the current warm-up phase from the account's start date.
 * - Days 1–4:  Phase 1 — Read-only (fetch subreddit posts, no writes)
 * - Days 5–8:  Phase 2 — 1 text post every 2 days, no links
 * - Days 9–14: Phase 3 — 1–2 helpful comments/day (no links, no promo)
 * - Day 15+:   Phase 4 — Full posting + product mentions under 90/10 rule
 */
export function getWarmupPhase(
  accountStartDateIso: string,
  now: Date = new Date()
): WarmupPhaseInfo {
  const start = new Date(accountStartDateIso);
  const diffMs = Math.max(0, now.getTime() - start.getTime());
  const dayNumber = Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;

  if (dayNumber <= 4) {
    return {
      phase: 1,
      dayNumber,
      name: "Read-Only Lurker",
      dayRangeLabel: "Days 1–4",
      description:
        "Browse target subreddits and learn community tone. All write actions (posts and comments) are blocked.",
      canPostText: false,
      canPostLink: false,
      canComment: false,
      canMentionProduct: false,
      maxTextPostsPer48h: 0,
      maxCommentsPer24h: 0,
      promoRatioLimit: null,
      daysUntilNextPhase: 5 - dayNumber,
    };
  }

  if (dayNumber <= 8) {
    return {
      phase: 2,
      dayNumber,
      name: "Text Posts Only",
      dayRangeLabel: "Days 5–8",
      description:
        "Publish at most 1 genuine text post every 2 days. External links, link posts, and product mentions are blocked.",
      canPostText: true,
      canPostLink: false,
      canComment: false,
      canMentionProduct: false,
      maxTextPostsPer48h: 1,
      maxCommentsPer24h: 0,
      promoRatioLimit: null,
      daysUntilNextPhase: 9 - dayNumber,
    };
  }

  if (dayNumber <= 14) {
    return {
      phase: 3,
      dayNumber,
      name: "Helpful Commenting",
      dayRangeLabel: "Days 9–14",
      description:
        "Post 1–2 genuinely helpful comments per day (and optional text posts). No links or product mentions yet.",
      canPostText: true,
      canPostLink: false,
      canComment: true,
      canMentionProduct: false,
      maxTextPostsPer48h: 1,
      maxCommentsPer24h: 2,
      promoRatioLimit: null,
      daysUntilNextPhase: 15 - dayNumber,
    };
  }

  return {
    phase: 4,
    dayNumber,
    name: "Established (90/10 Rule)",
    dayRangeLabel: "Day 15+",
    description:
      "Full posting and commenting unlocked. Product mentions are allowed under the 90/10 rule (≤10% promotional content).",
    canPostText: true,
    canPostLink: true,
    canComment: true,
    canMentionProduct: true,
    maxTextPostsPer48h: null,
    maxCommentsPer24h: null,
    promoRatioLimit: 0.1,
    daysUntilNextPhase: null,
  };
}

export function containsUrl(text: string): boolean {
  return URL_REGEX.test(text);
}

export function computeSafetyMetrics(
  allPosts: ScheduledPostDoc[],
  systemState: SystemStateDoc | null,
  now: Date = new Date()
): SafetyMetrics {
  const nowMs = now.getTime();
  const oneHourAgo = nowMs - 60 * 60 * 1000;
  const oneDayAgo = nowMs - 24 * 60 * 60 * 1000;
  const twoDaysAgo = nowMs - 48 * 60 * 60 * 1000;

  const published = allPosts.filter(
    (p) => p.status === "posted" || p.status === "removed"
  );

  const writesLastHour = published.filter(
    (p) => p.postedAt && new Date(p.postedAt).getTime() >= oneHourAgo
  ).length;

  const writesLast24Hours = published.filter(
    (p) => p.postedAt && new Date(p.postedAt).getTime() >= oneDayAgo
  ).length;

  const textPostsLast48Hours = published.filter(
    (p) =>
      p.type === "text" &&
      p.postedAt &&
      new Date(p.postedAt).getTime() >= twoDaysAgo
  ).length;

  const commentsLast24Hours = published.filter(
    (p) =>
      p.type === "comment" &&
      p.postedAt &&
      new Date(p.postedAt).getTime() >= oneDayAgo
  ).length;

  const totalPublished = published.length;
  const promotionalPublished = published.filter((p) => p.isPromotional).length;
  const promotionalRatio =
    totalPublished > 0 ? promotionalPublished / totalPublished : 0;

  const pausedUntil = systemState?.pausedUntil ?? null;
  const isPaused = Boolean(pausedUntil && new Date(pausedUntil).getTime() > nowMs);

  return {
    writesLastHour,
    maxWritesPerHour: MAX_WRITES_PER_HOUR,
    writesLast24Hours,
    maxWritesPerDay: MAX_WRITES_PER_DAY,
    textPostsLast48Hours,
    commentsLast24Hours,
    totalPublished,
    promotionalPublished,
    promotionalRatio,
    pausedUntil: isPaused ? pausedUntil : null,
    pauseReason: isPaused ? systemState?.pauseReason ?? null : null,
    isPaused,
  };
}

export interface ValidationInput {
  postIdToExclude?: string;
  subreddit: string;
  type: PostType;
  title: string;
  body: string;
  url?: string;
  parentFullname?: string;
  isPromotional: boolean;
  contentHash: string;
  normalizedText: string;
  targetTime: Date; // scheduledAt (for queue check) or now (for publish check)
  accountStartDate: string;
  existingPosts: ScheduledPostDoc[];
  systemState: SystemStateDoc | null;
  mode: "schedule" | "publish";
}

export interface ValidationResult {
  allowed: boolean;
  errors: string[];
  phaseAtTarget: WarmupPhaseInfo;
}

/**
 * Authoritative validation against warm-up phases, rate limits, duplicate detection,
 * 90/10 self-promotion ratio, and 72-hour auto-pause guardrails.
 */
export function validatePostGuardrails(input: ValidationInput): ValidationResult {
  const errors: string[] = [];
  const { targetTime, mode } = input;
  const phase = getWarmupPhase(input.accountStartDate, targetTime);

  // 1. Auto-pause / manual pause check
  if (input.systemState?.pausedUntil) {
    const pausedUntilMs = new Date(input.systemState.pausedUntil).getTime();
    if (pausedUntilMs > targetTime.getTime()) {
      errors.push(
        `Queue is paused until ${new Date(pausedUntilMs).toISOString()} (${
          input.systemState.pauseReason ?? "safety pause"
        }).`
      );
    }
  }

  // 2. Warm-up phase gating
  if (phase.phase === 1) {
    errors.push(
      `Phase 1 (Days 1–4, currently Day ${phase.dayNumber}) is read-only. Write actions are disabled until Day 5.`
    );
  }

  if (input.type === "text" && !phase.canPostText) {
    errors.push(`Text posts are not allowed during Phase ${phase.phase} (${phase.dayRangeLabel}).`);
  }

  if (input.type === "link" && !phase.canPostLink) {
    errors.push(
      `Link posts are blocked during Phase ${phase.phase} (${phase.dayRangeLabel}). Link posts unlock on Day 15.`
    );
  }

  if (input.type === "comment" && !phase.canComment) {
    errors.push(
      `Comments are blocked during Phase ${phase.phase} (${phase.dayRangeLabel}). Helpful commenting unlocks on Day 9.`
    );
  }

  // Block embedded URLs in body/title during Phases 1-3
  if (!phase.canPostLink && (containsUrl(input.body) || containsUrl(input.title))) {
    errors.push(
      `Links/URLs in post text are not allowed during Phase ${phase.phase} (${phase.dayRangeLabel}). Remove URLs until Day 15.`
    );
  }

  // Block product mentions during Phases 1-3
  if (input.isPromotional && !phase.canMentionProduct) {
    errors.push(
      `Product mentions / promotional posts are blocked during Phase ${phase.phase} (${phase.dayRangeLabel}). They unlock on Day 15 under the 90/10 rule.`
    );
  }

  // Required fields per type
  if (input.type === "link" && !input.url?.trim()) {
    errors.push("A valid URL is required for link posts.");
  }
  if (input.type === "comment" && !input.parentFullname?.trim()) {
    errors.push("A parent post fullname (e.g. t3_xxxxx) is required for comments.");
  }
  if (input.type !== "comment" && !input.title.trim()) {
    errors.push("A post title is required.");
  }

  // Active posts excluding the one being edited/executed
  const otherPosts = input.existingPosts.filter(
    (p) => p.id !== input.postIdToExclude && p.status !== "failed"
  );

  // Relevant timestamps for window checks:
  // In "publish" mode, check actual posted items around now.
  // In "schedule" mode, check both posted and queued items around targetTime.
  const windowCandidates =
    mode === "publish"
      ? otherPosts.filter((p) => p.status === "posted" || p.status === "removed")
      : otherPosts.filter(
          (p) =>
            p.status === "posted" ||
            p.status === "removed" ||
            p.status === "queued" ||
            p.status === "dispatching"
        );

  const getItemTimeMs = (p: ScheduledPostDoc): number => {
    const ts = p.postedAt ?? p.scheduledAt;
    return new Date(ts).getTime();
  };

  const targetMs = targetTime.getTime();
  const hourMs = 60 * 60 * 1000;
  const dayMs = 24 * hourMs;
  const twoDaysMs = 48 * hourMs;

  // 3. Rate limit: max 1 write per hour
  const withinHour = windowCandidates.filter((p) => {
    const t = getItemTimeMs(p);
    return mode === "publish"
      ? t >= targetMs - hourMs && t <= targetMs
      : Math.abs(t - targetMs) < hourMs;
  });
  if (withinHour.length >= MAX_WRITES_PER_HOUR) {
    errors.push(
      `Hourly safety limit reached (max ${MAX_WRITES_PER_HOUR} write per hour). Space posts at least 60 minutes apart.`
    );
  }

  // 4. Rate limit: max 5 writes per 24 hours
  const withinDay = windowCandidates.filter((p) => {
    const t = getItemTimeMs(p);
    return mode === "publish"
      ? t >= targetMs - dayMs && t <= targetMs
      : Math.abs(t - targetMs) < dayMs;
  });
  if (withinDay.length >= MAX_WRITES_PER_DAY) {
    errors.push(
      `Daily safety limit reached (max ${MAX_WRITES_PER_DAY} writes per 24 hours).`
    );
  }

  // 5. Phase-specific cadence limits
  if (phase.maxTextPostsPer48h !== null && input.type === "text") {
    const textIn48h = windowCandidates.filter((p) => {
      if (p.type !== "text") return false;
      const t = getItemTimeMs(p);
      return mode === "publish"
        ? t >= targetMs - twoDaysMs && t <= targetMs
        : Math.abs(t - targetMs) < twoDaysMs;
    });
    if (textIn48h.length >= phase.maxTextPostsPer48h) {
      errors.push(
        `Phase ${phase.phase} limit: at most ${phase.maxTextPostsPer48h} text post every 2 days (48 hours).`
      );
    }
  }

  if (phase.maxCommentsPer24h !== null && input.type === "comment") {
    const commentsIn24h = windowCandidates.filter((p) => {
      if (p.type !== "comment") return false;
      const t = getItemTimeMs(p);
      return mode === "publish"
        ? t >= targetMs - dayMs && t <= targetMs
        : Math.abs(t - targetMs) < dayMs;
    });
    if (commentsIn24h.length >= phase.maxCommentsPer24h) {
      errors.push(
        `Phase ${phase.phase} limit: at most ${phase.maxCommentsPer24h} helpful comments per 24 hours.`
      );
    }
  }

  // 6. 90/10 self-promotion rule in Phase 4
  if (input.isPromotional && phase.promoRatioLimit !== null) {
    const counted = windowCandidates;
    const totalAfter = counted.length + 1;
    const promoAfter = counted.filter((p) => p.isPromotional).length + 1;
    if (promoAfter / totalAfter > phase.promoRatioLimit) {
      const neededNonPromo = Math.max(0, promoAfter * 9 - (counted.length - (promoAfter - 1)));
      errors.push(
        `90/10 self-promotion rule exceeded (${promoAfter}/${totalAfter} = ${Math.round(
          (promoAfter / totalAfter) * 100
        )}% promotional). Publish at least ${neededNonPromo} more non-promotional post(s)/comment(s) first.`
      );
    }
  }

  // 7. Duplicate content detection across subreddits (and same subreddit)
  for (const existing of otherPosts) {
    if (existing.contentHash === input.contentHash) {
      errors.push(
        `Duplicate content blocked: identical content was already queued/posted to r/${existing.subreddit}.`
      );
      break;
    }
    if (
      existing.normalizedText &&
      input.normalizedText &&
      jaccardSimilarity(existing.normalizedText, input.normalizedText) >=
        DUPLICATE_SIMILARITY_THRESHOLD
    ) {
      errors.push(
        `Near-duplicate content blocked: content is too similar to an existing item in r/${existing.subreddit}.`
      );
      break;
    }
  }

  return {
    allowed: errors.length === 0,
    errors,
    phaseAtTarget: phase,
  };
}

/**
 * Determines whether a published post has triggered the 72-hour auto-pause rule:
 * heavy downvotes (score <= -3 or low upvote_ratio with negative/zero score) or removal.
 */
export function shouldTriggerAutoPause(postInfo: {
  score: number;
  upvoteRatio?: number;
  removedByCategory?: string | null;
  bannedBy?: string | null;
  selftext?: string;
}): { trigger: boolean; reason: string | null } {
  if (
    postInfo.removedByCategory ||
    postInfo.bannedBy ||
    postInfo.selftext === "[removed]"
  ) {
    const detail = postInfo.removedByCategory ?? "moderator/filter";
    return {
      trigger: true,
      reason: `Post was removed (${detail}). Auto-paused queue for ${AUTO_PAUSE_HOURS} hours.`,
    };
  }

  if (postInfo.score <= -3) {
    return {
      trigger: true,
      reason: `Post received heavy downvotes (score: ${postInfo.score}). Auto-paused queue for ${AUTO_PAUSE_HOURS} hours.`,
    };
  }

  if (
    typeof postInfo.upvoteRatio === "number" &&
    postInfo.upvoteRatio <= 0.3 &&
    postInfo.score <= 0
  ) {
    return {
      trigger: true,
      reason: `Post received heavily negative reception (upvote ratio: ${Math.round(
        postInfo.upvoteRatio * 100
      )}%). Auto-paused queue for ${AUTO_PAUSE_HOURS} hours.`,
    };
  }

  return { trigger: false, reason: null };
}
