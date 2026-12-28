import { normalizeResult, type BackgroundChunk, type BashInterpreter, type Effects, type ExternalCommandResult, type ExternalRequest, type ProgramOutcome } from '@/bash/interpreter/BashInterpreter';
import { DaemonParkSignal, ExitSignal } from '@/bash/errors/BashError';

export interface ProcessEnd {
  readonly exitCode: number;
  readonly killedBy?: string;
  readonly cpuMs?: number;
}

export interface NetworkAnswer {
  readonly result: ExternalCommandResult;
  readonly seconds: number;
  readonly heldUntil?: Promise<ExternalCommandResult>;
}

export interface ProcessHost {
  inside<T>(run: () => T): { readonly value: T; readonly seconds: number };
  now(): number;
  dispatch(request: ExternalRequest): ExternalCommandResult | Promise<NetworkAnswer>;
  pause(seconds: number, request: ExternalRequest | null, resume: (killedChild?: number) => void): () => void;
  written(chunks: readonly BackgroundChunk[]): void;
  ended(end: ProcessEnd): void;
}

export interface SteppedProgram {
  readonly steps: Effects<ProgramOutcome>;
  readonly interpreter: BashInterpreter | null;
}

const NOTHING: ExternalCommandResult = { output: '', exitCode: 0 };
const BUSY_LOOP_SLICE_SECONDS = 1;
const CHECKPOINTS_OF_A_BUSY_LOOP = 40;
const EX_NOTFOUND = 127;

type Feed = { readonly result: ExternalCommandResult } | { readonly thrown: unknown };

interface Suspension {
  readonly request: ExternalRequest | null;
  readonly feed: Feed | Promise<NetworkAnswer>;
  readonly busySeconds?: number;
}

export function* loneCommand(argv: readonly string[], input?: string): Effects<ProgramOutcome> {
  return outcomeOf(yield { argv: input ? [...argv, input] : [...argv], stdin: input });
}

export function* typedShell(shell: { exitCode(): number }): Effects<ProgramOutcome> {
  yield { argv: [], until: () => new Promise(() => undefined) };
  return outcomeOf({ output: '', exitCode: shell.exitCode() });
}

export function* finishedProgram(result: ExternalCommandResult): Effects<ProgramOutcome> {
  return outcomeOf(result);
}

function outcomeOf(result: ExternalCommandResult): ProgramOutcome {
  const chunks = result.chunks?.map(({ fd, text, at }) => ({ fd, text, at: at ?? 0 }))
    ?? [{ fd: 1 as const, text: result.output, at: 0 }, { fd: 2 as const, text: result.stderr ?? '', at: 0 }].filter(({ text }) => text !== '');
  return { chunks, output: result.output, exitCode: result.exitCode, stderr: result.stderr ?? '', exited: false };
}

export class SteppedProcess {
  private held: BackgroundChunk[] = [];
  private suspended: { cancel(): void; resume(): void } | null = null;
  private over = false;
  private checkpoints = 0;

  constructor(private readonly program: SteppedProgram, private readonly host: ProcessHost) {}

  start(): void {
    this.run({ result: NOTHING });
  }

  get isOver(): boolean {
    return this.over;
  }

  handles(signal: string): boolean {
    return this.program.interpreter?.getTrap(signal) !== undefined;
  }

  interrupt(): void {
    this.suspended?.resume();
  }

  abandon(): void {
    if (this.over) return;
    this.over = true;
    this.suspended?.cancel();
    this.suspended = null;
    this.releaseDue(true);
  }

  private run(first: Feed): void {
    let feed = first;
    while (!this.over) {
      const { value: step, seconds: spent } = this.host.inside(() => this.advance(feed));
      if (step === null) {
        this.finishAfter(spent);
        return;
      }
      this.releaseDue(false);
      if (step.feed instanceof Promise) {
        this.awaitNetwork(step.feed, step.request);
        return;
      }
      feed = step.feed;
      if (this.pausesFor(spent + (step.busySeconds ?? 0), step.request, feed)) return;
    }
  }

  private outcome: ProcessEnd = { exitCode: 0 };

  private finishAfter(seconds: number): void {
    const finish = (): void => {
      if (this.over) return;
      this.suspended = null;
      this.releaseDue(true);
      this.over = true;
      this.host.ended(this.outcome);
    };
    if (seconds <= 0) {
      finish();
      return;
    }
    this.releaseDue(false);
    const cancel = this.host.pause(seconds, null, finish);
    this.suspended = { cancel, resume: () => { cancel(); finish(); } };
  }

  private awaitNetwork(pending: Promise<NetworkAnswer>, request: ExternalRequest | null): void {
    let current = true;
    const settle = (feed: Feed, seconds: number): void => {
      if (!current) return;
      current = false;
      this.suspended = null;
      if (!this.pausesFor(seconds, request, feed)) this.run(feed);
    };
    this.suspended = { cancel: () => { current = false; }, resume: () => settle({ result: NOTHING }, 0) };
    pending.then(
      ({ result, seconds, heldUntil }) => {
        if (heldUntil === undefined) { settle({ result: normalizeResult(result) }, seconds); return; }
        if (current) this.host.written(outcomeOf(normalizeResult(result)).chunks);
        void heldUntil.then((last) => settle({ result: normalizeResult(last) }, 0));
      },
      () => settle({ result: { output: '', exitCode: EX_NOTFOUND } }, 0));
  }

  private pausesFor(seconds: number, request: ExternalRequest | null, settled: Feed): boolean {
    if (seconds <= 0) return false;
    this.checkpoints = 0;
    const cancel = this.host.pause(seconds, request, (killedChild) => {
      this.suspended = null;
      this.run(killedChild === undefined ? settled : { result: { output: '', exitCode: killedChild } });
    });
    this.suspended = { cancel, resume: () => { cancel(); this.suspended = null; this.run(settled); } };
    return true;
  }

  private advance(feed: Feed): Suspension | null {
    const { steps } = this.program;
    try {
      const step = 'thrown' in feed ? steps.throw(feed.thrown) : steps.next(feed.result);
      this.collect();
      if (step.done === true) {
        this.outcome = { exitCode: step.value.exitCode, ...(step.value.killedBy === undefined ? {} : { killedBy: step.value.killedBy }) };
        if (this.program.interpreter === null) this.held.push(...step.value.chunks);
        return null;
      }
      return this.answer(step.value);
    } catch (error) {
      this.collect();
      if (error instanceof DaemonParkSignal) return { request: null, feed: new Promise(() => undefined) };
      this.outcome = { exitCode: error instanceof ExitSignal ? error.exitCode : EX_NOTFOUND };
      return null;
    }
  }

  private answer(request: ExternalRequest): Suspension {
    if (request.checkpoint === true) {
      this.checkpoints++;
      if (this.checkpoints < CHECKPOINTS_OF_A_BUSY_LOOP) return { request: null, feed: { result: NOTHING }, busySeconds: 0 };
      this.checkpoints = 0;
      return { request: null, feed: { result: NOTHING }, busySeconds: BUSY_LOOP_SLICE_SECONDS };
    }
    if (request.until !== undefined) return { request: null, feed: request.until().then(() => ({ result: NOTHING, seconds: 0 })) };
    try {
      const raw = this.host.dispatch(request);
      return { request, feed: raw instanceof Promise ? raw : { result: normalizeResult(raw) } };
    } catch (error) {
      return { request, feed: error instanceof ExitSignal || error instanceof DaemonParkSignal ? { thrown: error } : { result: { output: '', exitCode: EX_NOTFOUND } } };
    }
  }

  private collect(): void {
    if (this.program.interpreter !== null) this.held.push(...this.program.interpreter.drainOutput());
  }

  private releaseDue(everything: boolean): void {
    const now = this.host.now();
    const due = everything ? this.held : this.held.filter(({ at }) => at <= now);
    this.held = everything ? [] : this.held.filter(({ at }) => at > now);
    if (due.length > 0) this.host.written(due);
  }
}
