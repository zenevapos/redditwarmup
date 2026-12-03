import type { Request, Response } from "express";

/**
 * Applies CORS headers and optional single-user X-App-Secret authentication
 * for frontend -> Cloud Functions requests.
 */
export function applyCorsAndAuth(req: Request, res: Response): boolean {
  const allowedOrigin = process.env.ALLOWED_ORIGIN || "*";
  const requestOrigin = req.headers.origin;

  if (allowedOrigin === "*") {
    res.setHeader("Access-Control-Allow-Origin", requestOrigin || "*");
  } else {
    const allowedList = allowedOrigin.split(",").map((o) => o.trim());
    if (requestOrigin && allowedList.includes(requestOrigin)) {
      res.setHeader("Access-Control-Allow-Origin", requestOrigin);
    } else {
      res.setHeader("Access-Control-Allow-Origin", allowedList[0]);
    }
  }

  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-App-Secret"
  );

  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return false;
  }

  const expectedSecret = process.env.APP_API_SECRET?.trim();
  if (expectedSecret) {
    const provided = (req.headers["x-app-secret"] as string | undefined)?.trim();
    if (provided !== expectedSecret) {
      res.status(401).json({ error: "Unauthorized: invalid or missing X-App-Secret header." });
      return false;
    }
  }

  return true;
}

export function sendError(res: Response, status: number, err: unknown): void {
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : "Internal server error";
  res.status(status).json({ error: message });
}
