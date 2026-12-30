export function shellAccountingArguments(taskId: number, startedMs: number, nowMs: number, moment: 'start' | 'stop' | 'interim'): string[] {
  const now = Math.floor(nowMs / 1000);
  const started = Math.floor(startedMs / 1000);
  const args = [`task_id=${taskId}`, 'timezone=UTC', 'service=shell'];
  if (moment === 'start') return [`start_time=${started}`, ...args];
  const elapsed = `elapsed_time=${Math.max(0, now - started)}`;
  return moment === 'stop' ? [`stop_time=${now}`, ...args, elapsed] : [...args, elapsed];
}
