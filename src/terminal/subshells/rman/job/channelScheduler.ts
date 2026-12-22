import type { Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { JobChannel } from '../core/channelAllocation';

export type ChannelWork = Generator<number, Result<void, RmanError>, void>;

export interface WorkItem {
  readonly steps: Array<(channel: JobChannel) => ChannelWork>;
}

export type FailureOutcome = 'FATAL' | 'RUN_ELSEWHERE' | 'NOT_RERUN';

export interface ChannelFailure {
  readonly channel: JobChannel;
  readonly error: RmanError;
  readonly at: number;
}

export interface SchedulerHost {
  now(): number;
  spend(ms: number): void;
  classify(error: RmanError): FailureOutcome;
  overcome(failure: ChannelFailure, outcome: 'RUN_ELSEWHERE' | 'NOT_RERUN'): void;
}

interface RunningStep {
  readonly channel: JobChannel;
  readonly item: WorkItem;
  readonly step: (channel: JobChannel) => ChannelWork;
  readonly work: ChannelWork;
  wakeAt: number;
}

export function runOnChannels(channels: ReadonlyArray<JobChannel>, items: ReadonlyArray<WorkItem>, host: SchedulerHost): ReadonlyArray<ChannelFailure> {
  const queue = [...items];
  const started = new Set<WorkItem>();
  const running: RunningStep[] = [];
  const idle: JobChannel[] = [];
  const failures: ChannelFailure[] = [];
  let usable = channels.length;
  let elapsed = 0;
  let stopped = false;

  const launch = (channel: JobChannel, opening: boolean): void => {
    const item = (opening ? queue.find(candidate => !started.has(candidate)) : undefined) ?? queue[0];
    const step = item?.steps.shift();
    if (item === undefined || step === undefined) {
      idle.push(channel);
      return;
    }
    started.add(item);
    if (item.steps.length === 0) queue.splice(queue.indexOf(item), 1);
    const run: RunningStep = { channel, item, step, work: step(channel), wakeAt: elapsed };
    running.push(run);
    advance(run);
  };

  const stopWith = (...last: ReadonlyArray<ChannelFailure>): void => {
    failures.splice(0, failures.length, ...last);
    stopped = true;
  };

  const settle = (run: RunningStep, error: RmanError): void => {
    const failure: ChannelFailure = { channel: run.channel, error, at: host.now() };
    const outcome = host.classify(error);
    if (outcome === 'FATAL' || channels.length === 1 || (outcome === 'RUN_ELSEWHERE' && usable === 1)) {
      stopWith(failure);
      return;
    }
    if (outcome === 'RUN_ELSEWHERE') {
      usable--;
      host.overcome(failure, outcome);
      const waiting = queue.indexOf(run.item);
      if (waiting >= 0) queue.splice(waiting, 1);
      run.item.steps.unshift(run.step);
      queue.unshift(run.item);
      const next = idle.shift();
      if (next !== undefined) launch(next, false);
      return;
    }
    failures.push(failure);
    const abandoned = queue.indexOf(run.item);
    if (abandoned >= 0) queue.splice(abandoned, 1);
    if (queue.length === 0 && running.length === 0) return;
    host.overcome(failure, outcome);
    launch(run.channel, false);
  };

  function advance(run: RunningStep): void {
    const result = run.work.next();
    if (result.done !== true) {
      run.wakeAt = elapsed + result.value;
      return;
    }
    running.splice(running.indexOf(run), 1);
    if (result.value.ok === false) settle(run, result.value.error);
    else launch(run.channel, false);
  }

  for (const channel of channels) if (!stopped) launch(channel, true);
  while (running.length > 0 && !stopped) {
    const next = running.reduce((earliest, run) => (
      run.wakeAt < earliest.wakeAt || (run.wakeAt === earliest.wakeAt && channels.indexOf(run.channel) < channels.indexOf(earliest.channel)) ? run : earliest));
    if (next.wakeAt > elapsed) {
      host.spend(next.wakeAt - elapsed);
      elapsed = next.wakeAt;
    }
    advance(next);
  }
  return failures;
}
