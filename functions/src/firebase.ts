import * as admin from "firebase-admin";
import { ActivityLogEntry } from "./types";

if (!admin.apps.length) {
  admin.initializeApp();
}

export const db = admin.firestore();

export const COLLECTIONS = {
  SECRETS: "secrets",
  CONFIG: "config",
  SUBREDDITS: "subreddits",
  POSTS: "posts",
  SYSTEM: "system",
  ACTIVITY_LOGS: "activityLogs",
} as const;

export const DOC_IDS = {
  CREDENTIALS: "credentials",
  REDDIT_AUTH: "redditAuth",
  ACCOUNT: "account",
  STATE: "state",
} as const;

export async function logActivity(
  action: string,
  level: ActivityLogEntry["level"],
  message: string,
  extra?: { postId?: string; subreddit?: string }
): Promise<void> {
  const ref = db.collection(COLLECTIONS.ACTIVITY_LOGS).doc();
  const entry: ActivityLogEntry = {
    id: ref.id,
    action,
    level,
    message,
    ...(extra?.postId ? { postId: extra.postId } : {}),
    ...(extra?.subreddit ? { subreddit: extra.subreddit } : {}),
    createdAt: new Date().toISOString(),
  };
  await ref.set(entry);
}
