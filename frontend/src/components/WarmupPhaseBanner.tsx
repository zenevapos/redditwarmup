"use client";

import { WarmupPhaseInfo } from "@/lib/types";
import { ShieldCheck, Lock, CheckCircle2 } from "lucide-react";

const PHASES = [
  { num: 1, label: "Days 1–4", title: "Read-Only" },
  { num: 2, label: "Days 5–8", title: "1 Text / 2 Days" },
  { num: 3, label: "Days 9–14", title: "1–2 Comments / Day" },
  { num: 4, label: "Day 15+", title: "90/10 Rule" },
];

export function WarmupPhaseBanner({
  phase,
  username,
}: {
  phase: WarmupPhaseInfo;
  username?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-reddit-orange/15 px-3 py-1 text-xs font-semibold text-reddit-orange">
              <ShieldCheck className="h-3.5 w-3.5" />
              Phase {phase.phase} · Day {phase.dayNumber}
            </span>
            {username && (
              <span className="text-xs text-slate-400">u/{username}</span>
            )}
          </div>
          <h2 className="mt-2 text-lg font-semibold text-white">
            {phase.name}{" "}
            <span className="text-sm font-normal text-slate-400">
              ({phase.dayRangeLabel})
            </span>
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-300">
            {phase.description}
          </p>
        </div>

        {phase.daysUntilNextPhase !== null && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-2.5 text-right">
            <p className="text-xs text-slate-400">Next phase unlocks in</p>
            <p className="text-lg font-bold text-white">
              {phase.daysUntilNextPhase} day
              {phase.daysUntilNextPhase === 1 ? "" : "s"}
            </p>
          </div>
        )}
      </div>

      {/* 4-phase stepper */}
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {PHASES.map((p) => {
          const isCompleted = phase.phase > p.num;
          const isCurrent = phase.phase === p.num;
          return (
            <div
              key={p.num}
              className={`rounded-lg border px-3 py-2.5 text-xs transition ${
                isCurrent
                  ? "border-reddit-orange bg-reddit-orange/10 text-white"
                  : isCompleted
                    ? "border-emerald-800/70 bg-emerald-950/30 text-emerald-300"
                    : "border-slate-800 bg-slate-950/40 text-slate-500"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">Phase {p.num}</span>
                {isCompleted ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : isCurrent ? (
                  <span className="h-2 w-2 rounded-full bg-reddit-orange" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-slate-600" />
                )}
              </div>
              <p className="mt-1 font-medium">{p.title}</p>
              <p className="text-[11px] opacity-80">{p.label}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
