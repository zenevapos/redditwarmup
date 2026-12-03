"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { PublicAccountConfig } from "@/lib/types";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";

export default function SetupPage() {
  const [existing, setExisting] = useState<PublicAccountConfig | null>(null);
  const [redditClientId, setRedditClientId] = useState("");
  const [redditClientSecret, setRedditClientSecret] = useState("");
  const [redditUsername, setRedditUsername] = useState("");
  const [redditPassword, setRedditPassword] = useState("");
  const [groqApiKey, setGroqApiKey] = useState("");
  const [targetSubreddits, setTargetSubreddits] = useState("SaaS, startups, Entrepreneur");
  const [accountStartDate, setAccountStartDate] = useState(
    () => new Date().toISOString().slice(0, 10)
  );
  const [productName, setProductName] = useState("");
  const [productDescription, setProductDescription] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    api
      .getDashboardState()
      .then((state) => {
        if (state.config?.configured) {
          setExisting(state.config);
          setRedditUsername(state.config.redditUsername || "");
          setTargetSubreddits(state.config.targetSubreddits.join(", "));
          if (state.config.accountStartDate) {
            setAccountStartDate(state.config.accountStartDate.slice(0, 10));
          }
          setProductName(state.config.productName || "");
          setProductDescription(state.config.productDescription || "");
        }
      })
      .catch(() => {
        // Ignore initial load error if backend isn't running yet
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await api.saveSetup({
        redditClientId,
        redditClientSecret,
        redditUsername,
        redditPassword,
        groqApiKey,
        targetSubreddits,
        accountStartDate: new Date(`${accountStartDate}T00:00:00Z`).toISOString(),
        productName,
        productDescription,
      });

      const subCount = Object.keys(res.rulesCached).length;
      setSuccess(
        `Authenticated with Reddit OAuth2! Token expires ${new Date(
          res.tokenExpiresAt
        ).toLocaleTimeString()}. Cached rules for ${subCount} subreddit(s). Current phase: Phase ${
          res.phase.phase
        } (Day ${res.phase.dayNumber}).`
      );
      setRedditPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Setup failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Setup & Credentials</h1>
        <p className="mt-1 text-sm text-slate-400">
          Connect your Reddit &ldquo;script&rdquo; app and Groq API key. Secrets are encrypted at
          rest in Firestore and never exposed to the browser.
        </p>
      </div>

      {existing?.configured && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-800/60 bg-emerald-950/30 p-4 text-sm">
          <div className="flex items-center gap-2.5 text-emerald-300">
            <CheckCircle2 className="h-5 w-5" />
            <div>
              <p className="font-semibold">
                Connected as u/{existing.redditUsername}
              </p>
              <p className="text-xs text-emerald-300/80">
                Token auto-refreshes every 50 min · Expires{" "}
                {existing.tokenExpiresAt
                  ? new Date(existing.tokenExpiresAt).toLocaleString()
                  : "soon"}
              </p>
            </div>
          </div>
          <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-medium text-emerald-200">
            Groq Key Saved
          </span>
        </div>
      )}

      {/* Quick key guide */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <a
          href="https://www.reddit.com/prefs/apps"
          target="_blank"
          rel="noreferrer"
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 transition hover:border-slate-700"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-white">
              1. Reddit &ldquo;script&rdquo; App
            </span>
            <ExternalLink className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Visit reddit.com/prefs/apps → Create another app → choose{" "}
            <strong className="text-slate-200">script</strong> → copy the Client ID
            (under app name) and Client Secret.
          </p>
        </a>

        <a
          href="https://console.groq.com/keys"
          target="_blank"
          rel="noreferrer"
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 transition hover:border-slate-700"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-white">
              2. Free Groq API Key
            </span>
            <ExternalLink className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Visit console.groq.com/keys → Create API Key. Used with{" "}
            <code className="text-slate-200">llama-3.3-70b-versatile</code> on the free
            tier.
          </p>
        </a>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/70 p-6"
      >
        {error && (
          <div className="rounded-lg border border-rose-800 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-lg border border-emerald-800 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-200">
            {success}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Reddit Client ID *
            </label>
            <input
              type="text"
              required
              value={redditClientId}
              onChange={(e) => setRedditClientId(e.target.value)}
              placeholder="e.g. aBcDeFgHiJkLmN"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Reddit Client Secret *
            </label>
            <input
              type="password"
              required
              value={redditClientSecret}
              onChange={(e) => setRedditClientSecret(e.target.value)}
              placeholder="••••••••••••••••••••"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Reddit Username *
            </label>
            <input
              type="text"
              required
              value={redditUsername}
              onChange={(e) => setRedditUsername(e.target.value)}
              placeholder="without u/"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Reddit Password *
            </label>
            <input
              type="password"
              required
              value={redditPassword}
              onChange={(e) => setRedditPassword(e.target.value)}
              placeholder="Account password (2FA must be off for script grant)"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300">
            Groq API Key (BYOK — optional if server default is configured)
          </label>
          <input
            type="password"
            value={groqApiKey}
            onChange={(e) => setGroqApiKey(e.target.value)}
            placeholder="gsk_... (leave blank to use server default key)"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300">
              Target Subreddits (comma-separated) *
            </label>
            <input
              type="text"
              required
              value={targetSubreddits}
              onChange={(e) => setTargetSubreddits(e.target.value)}
              placeholder="SaaS, indiehackers, webdev"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Warm-Up Start Date *
            </label>
            <input
              type="date"
              required
              value={accountStartDate}
              onChange={(e) => setAccountStartDate(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
            />
          </div>
        </div>

        <div className="border-t border-slate-800 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Optional: Product Context (only used on Day 15+ under 90/10 rule)
          </p>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Product Name
              </label>
              <input
                type="text"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. Acme Analytics"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                One-line Description
              </label>
              <input
                type="text"
                value={productDescription}
                onChange={(e) => setProductDescription(e.target.value)}
                placeholder="Privacy-friendly analytics for indie apps"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-reddit-orange focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Authenticates immediately via Reddit OAuth2 password grant
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-reddit-orange px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-reddit-orangeHover disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            {saving ? "Authenticating..." : "Save & Authenticate"}
          </button>
        </div>
      </form>
    </div>
  );
}
