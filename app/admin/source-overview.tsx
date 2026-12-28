"use client";
import { sourceHealth } from "@/lib/scraper-status";
import type { Source } from "@/lib/types";
import { adminTime } from "@/lib/admin-format";
import "./source-overview.css";

type Group = "working" | "problem" | "off";
const titles: Record<Group, string> = {
  working: "მუშაობს",
  problem: "პრობლემა აქვს",
  off: "გამორთულია",
};
const empty: Record<Group, string> = {
  working: "ამჟამად არცერთი წყარო არ მუშაობს.",
  problem: "პრობლემა არცერთ წყაროს არ აქვს.",
  off: "გამორთული წყარო არ არის.",
};

/** Which of the three piles a source belongs to, by the same rule as its status label. */
export function sourceGroup(source: Source, now: number): Group {
  const tone = sourceHealth(source, now).tone;
  return tone === "amber" ? "problem" : tone === "muted" ? "off" : "working";
}

function detail(source: Source, group: Group, label: string) {
  if (group === "off") return label;
  if (group === "problem") {
    const cause =
      source.last_error ||
      source.latest_run?.error ||
      source.quality_warning ||
      "";
    return cause ? `${label} · ${cause}` : label;
  }
  const last = source.last_success_at
    ? `ბოლოს შემოწმდა ${adminTime(source.last_success_at)}`
    : "ჯერ არ შემოწმებულა";
  return `${last} · ახალი 24 საათში: ${source.imported_24h ?? 0}`;
}

/** Every source in one of three columns: working, with a problem, switched off. */
export function SourceOverview({
  sources,
  now,
}: {
  sources: Source[];
  now: number;
}) {
  const groups: Record<Group, Source[]> = { working: [], problem: [], off: [] };
  for (const source of sources) groups[sourceGroup(source, now)].push(source);
  return (
    <div className="source-overview">
      {(["working", "problem", "off"] as const).map((group) => (
        <section key={group} data-group={group} aria-label={titles[group]}>
          <h3>
            {titles[group]} <span>{groups[group].length}</span>
          </h3>
          {groups[group].length ? (
            <ul>
              {groups[group].map((source) => (
                <li key={source.id}>
                  <strong>{source.name}</strong>
                  <span>
                    {detail(source, group, sourceHealth(source, now).label)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{empty[group]}</p>
          )}
        </section>
      ))}
    </div>
  );
}
