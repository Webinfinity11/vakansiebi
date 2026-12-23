import { runMessage } from './run-messages';
import type { Source, SourceRun } from './types';

export type SourceCheck = {
  /** problem: somebody should look; ok: works, `note` may explain a detail; off: switched off. */
  state: 'problem' | 'running' | 'ok' | 'off';
  label: string;
  note: string;
};
/** Whether a board works, judged by its last checks (newest first), in words for a person. */
export function sourceCheck(
  source: Pick<Source, 'enabled' | 'auto_enabled' | 'interval_minutes'>,
  runs: Pick<SourceRun, 'status' | 'started_at' | 'error'>[],
  now: number,
): SourceCheck {
  const last = runs[0];
  const note = last?.error ? runMessage(last.error) : '';
  if (!source.enabled) return { state: 'off', label: 'გამორთულია', note };
  if (!last) return { state: 'ok', label: 'ჯერ არ შემოწმებულა', note: '' };
  const age = now - Date.parse(last.started_at);
  if (last.status === 'running' && age < 25 * 60_000)
    return { state: 'running', label: 'ახლა მოწმდება', note: '' };
  // Partial means the vacancies came in and only a detail was left out.
  if (last.status !== 'success' && last.status !== 'partial') {
    const good = runs.findIndex(
      (run) => run.status === 'success' || run.status === 'partial',
    );
    const times = good < 0 ? runs.length : good;
    return {
      state: 'problem',
      label: times > 1 ? `ბოლო ${times} შემოწმება ვერ შედგა` : 'ბოლო შემოწმება ვერ შედგა',
      note,
    };
  }
  // A check is often some hours late; two whole turns missed is not a delay any more.
  if (source.auto_enabled && age > 2 * source.interval_minutes * 60_000 + 6 * 3600_000)
    return { state: 'problem', label: 'დიდი ხანია არ შემოწმებულა', note };
  return { state: 'ok', label: 'მუშაობს', note };
}
