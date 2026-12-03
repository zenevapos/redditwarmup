"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  Eye,
  EyeOff,
  Flame,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

function friendlyAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("auth/invalid-credential") || msg.includes("auth/wrong-password")) {
    return "Invalid email or password. Please try again.";
  }
  if (msg.includes("auth/user-not-found")) {
    return "No account found with this email. Sign up first.";
  }
  if (msg.includes("auth/too-many-requests")) {
    return "Too many login attempts. Please wait a minute and try again.";
  }
  return msg;
}

export default function LoginPage() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      router.replace("/");
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      {/* Ambient background glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-reddit-orange/15 blur-3xl" />

      <div className="relative grid w-full max-w-4xl grid-cols-1 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 shadow-2xl backdrop-blur-md md:grid-cols-12">
        {/* Left brand showcase */}
        <div className="flex flex-col justify-between bg-gradient-to-br from-slate-900 via-slate-900 to-reddit-orange/15 p-8 md:col-span-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-reddit-orange to-orange-600 text-white shadow-lg shadow-reddit-orange/25">
                <Flame className="h-5 w-5" />
              </div>
              <span className="text-lg font-bold tracking-tight text-white">
                RedditWarmup
              </span>
            </div>

            <h1 className="mt-8 text-2xl font-bold leading-snug text-white">
              Warm up Reddit accounts safely on autopilot.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Phased warm-up guardrails, Groq Llama 3.3 70B community-native
              drafting, and randomized Cloud Tasks publishing — all on free tiers.
            </p>
          </div>

          <div className="mt-8 space-y-3 text-xs text-slate-300">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>4-phase warm-up engine &amp; 90/10 self-promo rule</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              <span>Subreddit-rule-aware AI drafting via Groq</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 text-reddit-orange" />
              <span>AES-256 encrypted secrets &amp; 72h auto-pause safety</span>
            </div>
          </div>
        </div>

        {/* Right login form */}
        <div className="p-8 md:col-span-7">
          <h2 className="text-xl font-bold text-white">Welcome back</h2>
          <p className="mt-1 text-sm text-slate-400">
            Sign in to access your warm-up dashboard and scheduler.
          </p>

          {error && (
            <div className="mt-5 rounded-lg border border-rose-800 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-reddit-orange focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-10 text-sm text-white placeholder:text-slate-500 focus:border-reddit-orange focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-reddit-orange px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-reddit-orange/20 transition hover:bg-reddit-orangeHover disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-400">
            Don&apos;t have an account yet?{" "}
            <Link
              href="/signup"
              className="font-semibold text-reddit-orange hover:underline"
            >
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
