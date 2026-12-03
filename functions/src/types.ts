export type PostType = "text" | "link" | "comment";

export type PostStatus =
  | "queued"
  | "dispatching"
  | "posted"
  | "failed"
  | "removed";

export type WarmupPhaseNumber = 1 | 2 | 3 | 4;

export interface WarmupPhaseInfo {
  phase: WarmupPhaseNumber;
  dayNumber: number;
  name: string;
  dayRangeLabel: string;
  description: string;
  canPostText: boolean;
  canPostLink: boolean;
  canComment: boolean;
  canMentionProduct: boolean;
  maxTextPostsPer48h: number | null;
  maxCommentsPer24h: number | null;
  promoRatioLimit: number | null; // 0.10 in Phase 4 (90/10 rule)
  daysUntilNextPhase: number | null;
}

export interface SubredditRule {
  shortName: string;
  description: string;
  kind: string;
}

export interface SubredditDoc {
  name: string;
  rules: SubredditRule[];
  updatedAt: string;
}

export interface PublicAccountConfig {
  configured: boolean;
  redditUsername: string;
  targetSubreddits: string[];
  accountStartDate: string; // ISO string
  productName?: string;
  productDescription?: string;
  hasGroqKey: boolean;
  tokenExpiresAt?: string;
  lastTokenRefreshAt?: string;
}

export interface EncryptedSecretsDoc {
  redditClientId: string;
  redditClientSecret: string;
  redditUsername: string;
  redditPassword: string;
  groqApiKey: string;
  updatedAt: string;
}

export interface RedditAuthDoc {
  accessToken: string; // encrypted
  refreshToken?: string; // encrypted, optional for script password grant
  tokenType: string;
  scope: string;
  expiresAt: string; // ISO timestamp
  refreshedAt: string; // ISO timestamp
}

export interface SystemStateDoc {
  pausedUntil: string | null; // ISO timestamp
  pauseReason: string | null;
  pausedManually: boolean;
  updatedAt: string;
}

export interface ScheduledPostDoc {
  id: string;
  subreddit: string;
  type: PostType;
  title: string;
  body: string;
  url?: string;
  parentFullname?: string; // e.g. t3_abc123 for comments
  isPromotional: boolean;
  scheduledAt: string; // ISO timestamp
  dispatchedAt?: string;
  randomizedExecuteAt?: string;
  postedAt?: string;
  status: PostStatus;
  attempts: number;
  errorMessage?: string;
  contentHash: string;
  normalizedText: string;
  redditId?: string;
  redditFullname?: string;
  redditPermalink?: string;
  karma?: number;
  upvoteRatio?: number;
  numComments?: number;
  removed?: boolean;
  removedReason?: string;
  lastCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafetyMetrics {
  writesLastHour: number;
  maxWritesPerHour: number;
  writesLast24Hours: number;
  maxWritesPerDay: number;
  textPostsLast48Hours: number;
  commentsLast24Hours: number;
  totalPublished: number;
  promotionalPublished: number;
  promotionalRatio: number;
  pausedUntil: string | null;
  pauseReason: string | null;
  isPaused: boolean;
}

export interface ActivityLogEntry {
  id: string;
  action: string;
  level: "info" | "warn" | "error";
  message: string;
  postId?: string;
  subreddit?: string;
  createdAt: string;
}

export interface RedditFeedPost {
  id: string;
  fullname: string;
  subreddit: string;
  title: string;
  selftext: string;
  author: string;
  score: number;
  numComments: number;
  permalink: string;
  url: string;
  createdUtc: number;
}
