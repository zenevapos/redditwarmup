import { CloudTasksClient } from "@google-cloud/tasks";

let tasksClient: CloudTasksClient | null = null;

function getTasksClient(): CloudTasksClient {
  if (!tasksClient) {
    tasksClient = new CloudTasksClient();
  }
  return tasksClient;
}

/**
 * Computes a randomized execution time within ±10 minutes of scheduledAt,
 * clamped to at least 5 seconds from now so posting times aren't machine-perfect.
 */
export function computeRandomizedExecuteTime(
  scheduledAtIso: string,
  now: Date = new Date()
): Date {
  const scheduledMs = new Date(scheduledAtIso).getTime();
  // Random integer offset in [-600, +600] seconds (±10 minutes)
  const jitterSeconds = Math.floor(Math.random() * 1201) - 600;
  const candidateMs = scheduledMs + jitterSeconds * 1000;
  const minMs = now.getTime() + 5000;
  return new Date(Math.max(candidateMs, minMs));
}

/**
 * Enqueues a publish task in Google Cloud Tasks targeting executePublishTask.
 * In local Firebase Emulator mode, dispatches directly via HTTP POST so local testing works seamlessly.
 */
export async function enqueuePublishTask(params: {
  postId: string;
  executeAt: Date;
}): Promise<{ taskName: string; mode: "cloud_tasks" | "emulator" }> {
  const project =
    process.env.GCLOUD_PROJECT_ID ||
    process.env.GCLOUD_PROJECT ||
    process.env.GCP_PROJECT ||
    "";
  const location = process.env.CLOUD_TASKS_LOCATION || "us-central1";
  const queue = process.env.CLOUD_TASKS_QUEUE || "reddit-publish-queue";
  const functionsBaseUrl =
    process.env.FUNCTIONS_BASE_URL ||
    `https://${location}-${project}.cloudfunctions.net`;
  const targetUrl = `${functionsBaseUrl.replace(/\/$/, "")}/executePublishTask`;
  const taskSecret = process.env.TASKS_HANDLER_SECRET || "";

  // Local emulator fallback
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    const emulatorUrl = `http://127.0.0.1:5001/${project || "demo-reddit-warmup"}/${location}/executePublishTask`;
    const res = await fetch(emulatorUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(taskSecret ? { "X-Cloud-Tasks-Secret": taskSecret } : {}),
        "X-CloudTasks-TaskRetryCount": "0",
      },
      body: JSON.stringify({ postId: params.postId }),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Emulator task dispatch failed (${res.status}): ${txt}`);
    }
    return {
      taskName: `emulator-task-${params.postId}-${Date.now()}`,
      mode: "emulator",
    };
  }

  if (!project) {
    throw new Error(
      "GCLOUD_PROJECT_ID is not set. Configure it in functions/.env before deploying."
    );
  }

  const client = getTasksClient();
  const parent = client.queuePath(project, location, queue);

  const payload = Buffer.from(
    JSON.stringify({ postId: params.postId })
  ).toString("base64");

  const [response] = await client.createTask({
    parent,
    task: {
      scheduleTime: {
        seconds: Math.floor(params.executeAt.getTime() / 1000),
      },
      httpRequest: {
        httpMethod: "POST",
        url: targetUrl,
        headers: {
          "Content-Type": "application/json",
          ...(taskSecret ? { "X-Cloud-Tasks-Secret": taskSecret } : {}),
        },
        body: payload,
      },
    },
  });

  return {
    taskName: response.name ?? `task-${params.postId}`,
    mode: "cloud_tasks",
  };
}
