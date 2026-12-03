# RedditWarmup

A zero-budget, full-stack **Reddit account warm-up and post scheduling tool** built with Next.js 14+ (App Router, TypeScript, Tailwind CSS), Firebase (Firestore, Cloud Functions, Cloud Scheduler, Cloud Tasks), the official Reddit Data API (OAuth2 `script` password grant), and Groq (`llama-3.3-70b-versatile`).

---

## Architecture & Free-Tier Stack

| Layer | Service | Free Tier Allowance |
| --- | --- | --- |
| **Frontend** | Next.js 14+ (App Router, TypeScript, Tailwind CSS) | Free on Vercel Hobby or Firebase Hosting |
| **Database** | Cloud Firestore | 1 GiB storage, 50K reads / 20K writes / day |
| **Backend** | Firebase Cloud Functions v2 (TypeScript) | 2M invocations / month free |
| **Cron Jobs** | Cloud Scheduler (`refreshRedditToken`, `dispatchDuePosts`, `monitorPublishedPosts`) | 3 jobs / month free |
| **Delayed Queue** | Cloud Tasks (`reddit-publish-queue`) | 1M operations / month free |
| **AI Drafting** | Groq API (`llama-3.3-70b-versatile`) | Free tier via `console.groq.com` |
| **Reddit Integration** | Official Reddit Data API (OAuth2 `script` app) | Free for non-commercial personal use |

> **Note on Firebase Blaze plan:** Firebase Cloud Functions v2, Cloud Scheduler, and Cloud Tasks require enabling the pay-as-you-go Blaze plan on your GCP project, while still staying **$0/month** within the generous Google Cloud free-tier quotas above (set a \$1 billing budget alert in GCP to be safe).

---

## Features

1. **Setup Screen (`/setup`)**
   - Enter Reddit Client ID, Client Secret, Reddit Username/Password, Groq API Key, target subreddits, warm-up start date, and optional product info (used only on Day 15+).
   - Authenticates immediately via Reddit OAuth2 password grant (`https://www.reddit.com/api/v1/access_token`), encrypts secrets at rest (AES-256-GCM via `ENCRYPTION_KEY`) inside a locked-down Firestore `secrets/` collection, and caches target subreddit rules.
2. **Automatic Token Refresh (`refreshRedditToken`)**
   - Scheduled Cloud Function runs **every 50 minutes** to refresh the Reddit access token before the 60-minute expiry.
3. **Warm-Up Phase Engine (`functions/src/warmup.ts`)**
   - **Days 1–4 (Phase 1 — Read-Only Lurker):** Fetch subreddit posts via `/feed`; all write actions are blocked.
   - **Days 5–8 (Phase 2 — Text Posts Only):** Max 1 text post every 2 days; links, URLs in body, comments, and product mentions are blocked.
   - **Days 9–14 (Phase 3 — Helpful Commenting):** 1–2 helpful comments/day (plus optional text posts); no links or product mentions.
   - **Day 15+ (Phase 4 — Established 90/10 Rule):** Full posting/commenting unlocked; product mentions allowed up to **10%** of total published contributions.
4. **AI Drafting with Groq (`/scheduler` & `draftWithGroq`)**
   - Calls `https://api.groq.com/openai/v1/chat/completions` using `llama-3.3-70b-versatile`.
   - Injects target subreddit name, cached subreddit rules, and current warm-up phase constraints so drafts sound like a genuine community member with zero marketing hype.
   - Outputs into an editable title/body editor before queuing.
5. **Calendar & Queue Scheduler (`/scheduler`)**
   - Monthly calendar grid + queue list. Supports `text`, `link`, and `comment` items saved to Firestore with `status: "queued"`.
6. **Randomized Publishing (`dispatchDuePosts` + `executePublishTask`)**
   - Cloud Scheduler runs every minute, queries due queued posts, and enqueues them in Cloud Tasks with a **randomized ±10 minute delay**.
   - Task handler publishes via `https://oauth.reddit.com/api/submit` (or `/api/comment` for comments) and retries up to **3 times with exponential backoff** via Cloud Tasks retry config.
7. **Safety Guardrails & Auto-Pause (`monitorPublishedPosts`)**
   - Max **1 write/hour** and **5 writes/day**.
   - Duplicate & near-duplicate content blocking across subreddits (SHA-256 + Jaccard similarity).
   - Scheduled post monitor checks karma and removal status via `/api/info` every 30 minutes and **auto-pauses the queue for 72 hours** if heavy downvotes or moderator/filter removal is detected.
8. **Activity Log Dashboard (`/`)**
   - Tracks current warm-up phase/day, hourly/daily write budgets, 90/10 ratio, karma received, post statuses (`queued`, `dispatching`, `posted`, `failed`, `removed`), and system event logs.

---

## Monorepo Structure

```text
.
├── frontend/               # Next.js 14+ App Router (TypeScript + Tailwind CSS)
│   ├── src/app/
│   │   ├── page.tsx        # Overview & Activity Log Dashboard
│   │   ├── scheduler/      # Groq AI Drafter + Calendar & Queue UI
│   │   ├── feed/           # Read-Only Subreddit Feed & Rule Inspector
│   │   └── setup/          # Reddit OAuth2 + Groq API Key Setup
│   └── src/lib/            # API client & shared TypeScript types
├── functions/              # Firebase Cloud Functions v2 (TypeScript)
│   └── src/
│       ├── index.ts        # Scheduled jobs, Cloud Tasks handler & HTTP API
│       ├── warmup.ts       # Warm-up phase engine & safety guardrails
│       ├── reddit.ts       # Reddit OAuth2 + Data API client
│       ├── groq.ts         # Groq Llama 3.3 70B drafting client
│       ├── tasks.ts        # Cloud Tasks dispatcher (±10m jitter + emulator fallback)
│       └── crypto.ts       # AES-256-GCM secret encryption & duplicate hashing
├── firebase.json           # Firebase Hosting/Functions/Firestore/Emulators config
├── firestore.rules         # Strict Firestore Security Rules (secrets blocked from clients)
├── firestore.indexes.json  # Composite indexes for scheduler & monitoring queries
└── .env.example            # All required frontend & backend environment variables
```

---

## Step-by-Step Setup

### 1. Get Your Reddit API Keys ("script" app)
1. Sign in to the Reddit account you want to warm up.
   - **Important:** Reddit's OAuth2 password grant requires 2FA to be disabled on that account (or appending `:2fa_code` is not supported for automated token refreshes).
2. Go to **[https://www.reddit.com/prefs/apps](https://www.reddit.com/prefs/apps)**.
3. Scroll down and click **"create another app..."** (or **"are you a developer? create an app..."**).
4. Fill in:
   - **name:** `RedditWarmup`
   - **type:** select **`script`** (personal use script)
   - **redirect uri:** `http://localhost:3000` (required field, not used by password grant)
5. Click **create app**.
6. Copy:
   - **Client ID:** the short string directly underneath `personal use script`
   - **Client Secret:** the value labeled `secret`

### 2. Get Your Free Groq API Key
1. Sign in at **[https://console.groq.com/keys](https://console.groq.com/keys)**.
2. Click **Create API Key**, name it `RedditWarmup`, and copy the `gsk_...` key.

### 3. Configure Firebase & Cloud Tasks
1. Create a Firebase project at [https://console.firebase.google.com](https://console.firebase.google.com) and enable **Firestore** (Native mode, `us-central1`).
2. Update `.firebaserc` with your Firebase project ID.
3. Enable the **Cloud Tasks API** and **Cloud Scheduler API** in Google Cloud Console, then create the Cloud Tasks queue with **3 retries and exponential backoff**:

```bash
gcloud tasks queues create reddit-publish-queue \
  --location=us-central1 \
  --max-attempts=3 \
  --min-backoff=30s \
  --max-backoff=300s \
  --max-doublings=3
```

### 4. Configure Environment Variables
Copy `.env.example` values into two files:

- **`functions/.env`** (backend variables: `GCLOUD_PROJECT_ID`, `CLOUD_TASKS_LOCATION`, `CLOUD_TASKS_QUEUE`, `FUNCTIONS_BASE_URL`, `APP_API_SECRET`, `TASKS_HANDLER_SECRET`, `ENCRYPTION_KEY`, `ALLOWED_ORIGIN`)
- **`frontend/.env.local`** (frontend variables: `NEXT_PUBLIC_FUNCTIONS_BASE_URL`, `NEXT_PUBLIC_APP_API_SECRET`)

Generate a 32-byte hex `ENCRYPTION_KEY`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 5. Install Dependencies
```bash
npm --prefix functions install
npm --prefix frontend install
```

### 6. Run Locally with Firebase Emulators
Terminal 1 — build & start Firestore + Functions emulators:
```bash
npm run build:functions
npm run emulators
```

Terminal 2 — start Next.js dev server:
```bash
npm run dev:frontend
```

Open [http://localhost:3000/setup](http://localhost:3000/setup), enter your Reddit & Groq keys, and click **Save & Authenticate**.

### 7. Deploy to Production
1. Deploy Firestore rules, indexes, and Cloud Functions:
   ```bash
   firebase deploy --only firestore,functions
   ```
2. Deploy `frontend/` to Vercel (free Hobby tier) or Firebase Hosting, setting `NEXT_PUBLIC_FUNCTIONS_BASE_URL` to `https://us-central1-<YOUR_PROJECT_ID>.cloudfunctions.net` and `NEXT_PUBLIC_APP_API_SECRET` to match `APP_API_SECRET`.
