"use client";

import { useMemo, useState } from "react";
import { ScheduledPostDoc } from "@/lib/types";
import { ChevronLeft, ChevronRight } from "lucide-react";

const STATUS_DOT: Record<ScheduledPostDoc["status"], string> = {
  queued: "bg-sky-400",
  dispatching: "bg-amber-400",
  posted: "bg-emerald-400",
  failed: "bg-rose-500",
  removed: "bg-rose-700",
};

export function SchedulerCalendar({
  posts,
  selectedDateKey,
  onSelectDateKey,
}: {
  posts: ScheduledPostDoc[];
  selectedDateKey: string | null;
  onSelectDateKey: (dateKey: string | null) => void;
}) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const year = cursor.getFullYear();
  const month = cursor.getMonth();

  const postsByDay = useMemo(() => {
    const map = new Map<string, ScheduledPostDoc[]>();
    for (const post of posts) {
      const d = new Date(post.scheduledAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(d.getDate()).padStart(2, "0")}`;
      const list = map.get(key) ?? [];
      list.push(post);
      map.set(key, list);
    }
    return map;
  }, [posts]);

  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<{ day: number | null; key: string }> = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ day: null, key: `empty-${i}` });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(
      d
    ).padStart(2, "0")}`;
    cells.push({ day: d, key });
  }

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(
    today.getMonth() + 1
  ).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const monthLabel = cursor.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-white">{monthLabel}</h3>
          <p className="text-xs text-slate-400">
            Click a day to filter the queue
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {selectedDateKey && (
            <button
              type="button"
              onClick={() => onSelectDateKey(null)}
              className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              Show all
            </button>
          )}
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          if (cell.day === null) {
            return <div key={cell.key} className="h-16 rounded-lg bg-slate-950/30" />;
          }
          const dayPosts = postsByDay.get(cell.key) ?? [];
          const isSelected = selectedDateKey === cell.key;
          const isToday = todayKey === cell.key;

          return (
            <button
              key={cell.key}
              type="button"
              onClick={() =>
                onSelectDateKey(isSelected ? null : cell.key)
              }
              className={`flex h-16 flex-col items-start justify-between rounded-lg border p-1.5 text-left transition ${
                isSelected
                  ? "border-reddit-orange bg-reddit-orange/15"
                  : isToday
                    ? "border-slate-600 bg-slate-800/70"
                    : "border-slate-800/80 bg-slate-950/50 hover:border-slate-700"
              }`}
            >
              <span
                className={`text-xs font-medium ${
                  isToday ? "text-reddit-orange" : "text-slate-300"
                }`}
              >
                {cell.day}
              </span>

              {dayPosts.length > 0 && (
                <div className="flex w-full flex-wrap gap-1">
                  {dayPosts.slice(0, 4).map((p) => (
                    <span
                      key={p.id}
                      title={`r/${p.subreddit} (${p.status})`}
                      className={`h-2 w-2 rounded-full ${STATUS_DOT[p.status]}`}
                    />
                  ))}
                  {dayPosts.length > 4 && (
                    <span className="text-[10px] text-slate-400">
                      +{dayPosts.length - 4}
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-sky-400" /> Queued
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-400" /> Dispatching
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400" /> Posted
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-500" /> Failed / Removed
        </span>
      </div>
    </div>
  );
}
