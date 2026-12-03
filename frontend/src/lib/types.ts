export type PostType = "text" | "link" | "comment";

export type PostStatus =
  | "queued"
  | "dispatching"
  | "posted"
  | "failed"
  | "removed";

export interface WarmupPhaseInfo {
  phase: 1 | 2 | 3 | 4;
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
  promoRatioLimit: number | null;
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
  accountStartDate: string;
  productName?: string;
  productDescription?: string;
  hasGroqKey: boolean;
  tokenExpiresAt?: string;
  lastTokenRefreshAt?: string;
}

export interface ScheduledPostDoc {
  id: string;
  subreddit: string;
  type: PostType;
  title: string;
  body: string;
  url?: string;
  parentFullname?: string;
  isPromotional: boolean;
  scheduledAt: string;
  dispatchedAt?: string;
  randomizedExecuteAt?: string;
  postedAt?: string;
  status: PostStatus;
  attempts: number;
  errorMessage?: string;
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

export interface DashboardState {
  configured: boolean;
  config: PublicAccountConfig | null;
  phase: WarmupPhaseInfo | null;
  safety: SafetyMetrics;
  subreddits: SubredditDoc[];
  posts: ScheduledPostDoc[];
  activityLogs: ActivityLogEntry[];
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
