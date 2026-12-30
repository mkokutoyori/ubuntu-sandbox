import type { RsyslogMessage } from '../Message';
import { renderTemplate, renderTemplateJson } from '../Template';
import type { ActionDefinition } from './Config';
import type { FileHandle, RsyslogHost } from './Host';
import type { ActionArguments, ActionOutcome, ActionProgress, MessageByMessageActionWorker, ActionWorker, ImmediateActionWorker, TransactionalActionWorker } from './Modules';
import type { Sleep } from './Execution';
import { jsonText } from '../Json';
import { RS_RET } from './Log';
import type { ScriptState } from '../config/Expressions';
import type { RenderContext } from '../Properties';

export type ActionState = 'ready' | 'retry' | 'suspended' | 'disabled';
export type SubmitResult = 'delivered' | 'dropped' | 'failed' | 'deferred' | 'requeued';

type CommitCode = 'ok' | 'suspended' | 'failed' | 'datafail' | 'disabled';

interface BatchEntry {
  readonly args: ActionArguments;
  readonly message: RsyslogMessage;
}

interface RetryReport {
  slept: boolean;
  sleepDeferred: boolean;
}

const freshReport = (): RetryReport => ({ slept: false, sleepDeferred: false });

export interface ActionServices {
  readonly host: RsyslogHost;
  renderContext(): RenderContext;
  log(severity: number, code: number, text: string): void;
  markIntervalSeconds(): number;
}

const PEER_POLL_MS = 250;
const LOCAL_RETRY_MS = 1000;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function ctime(epochMs: number, offsetMinutes: number): string {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${WEEKDAYS[shifted.getUTCDay()]} ${MONTHS[shifted.getUTCMonth()]} ${String(shifted.getUTCDate()).padStart(2, ' ')} `
    + `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())} ${shifted.getUTCFullYear()}`;
}

const COLLECTED_AS: Readonly<Record<CommitCode, SubmitResult>> = {
  ok: 'delivered', disabled: 'dropped', failed: 'failed', suspended: 'deferred', datafail: 'requeued',
};

export class ActionRuntime {
  state: ActionState = 'ready';
  readonly name: string;
  readonly moduleDisplayName: string;
  private worker: ActionWorker | null = null;
  private skipped = 0;
  private lastOccurrenceSeconds = 0;
  private lastExecutionSeconds = 0;
  private lastMessageSeconds = 0;
  private resumeAtSeconds = 0;
  private retriesInRow = 0;
  private resumeInRow = 0;
  private errorHandle: FileHandle | null = null;
  private errorFileSize = 0;
  private batch: BatchEntry[] = [];
  private hardFailure = false;
  private preparingMessage = false;
  private transactionalWorker: boolean | null = null;
  counters = {
    processed: 0, batchesProcessed: 0, failed: 0, suspended: 0, suspendedDuration: 0, resumed: 0,
    rateLimitAllowed: 0, rateLimitDropped: 0, rateLimitPaced: 0, rateLimitPacedMicroseconds: 0,
  };

  constructor(readonly definition: ActionDefinition, private readonly services: ActionServices, ordinal: number) {
    this.moduleDisplayName = definition.moduleDisplayName;
    this.name = definition.options.name ?? `action-${ordinal}-${definition.moduleDisplayName}`;
  }

  private nowSeconds(): number {
    return Math.floor(this.services.host.clock.wallMs() / 1000);
  }

  private ensureWorker(): ActionWorker {
    if (this.worker === null) this.worker = this.definition.instance.createWorker();
    return this.worker;
  }

  hup(): void {
    this.definition.instance.hup?.();
  }

  stop(): void {
    this.batch = [];
    this.errorHandle?.close();
    this.errorHandle = null;
    this.worker?.close();
    this.worker = null;
    this.definition.instance.teardown?.();
  }

  disable(): void {
    this.state = 'disabled';
  }

  private get transactional(): boolean {
    if (this.transactionalWorker === null) this.transactionalWorker = !('doAction' in this.ensureWorker());
    return this.transactionalWorker;
  }

  private stateCode(): CommitCode {
    switch (this.state) {
      case 'ready': return this.hardFailure ? 'datafail' : 'ok';
      case 'retry': return 'suspended';
      case 'suspended': return 'failed';
      case 'disabled': return 'disabled';
    }
  }

  private statusOf(code: CommitCode): number {
    switch (code) {
      case 'ok': return RS_RET.OK_VALUE;
      case 'suspended': return RS_RET.SUSPENDED;
      case 'failed': return RS_RET.ACTION_FAILED;
      case 'datafail': return RS_RET.DATAFAIL;
      case 'disabled': return RS_RET.DISABLE_ACTION;
    }
  }

  private *sleepBeforeRetryingTransaction(): Generator<Sleep, void> {
    const options = this.definition.options;
    if (options.resumeRetryCount === 0 || options.resumeInterval <= 0) return;
    yield { sleepMs: options.resumeInterval * 1000 };
  }

  private *transact(batch: readonly BatchEntry[]): Generator<Sleep, ActionOutcome> {
    const worker = this.ensureWorker() as TransactionalActionWorker;
    const entries = batch.map((entry) => entry.args);
    const outcome = yield* this.settled(() => worker.commitTransaction(entries));
    const pauseMs = worker.pauseAfterAction?.() ?? 0;
    if (pauseMs > 0) yield { sleepMs: pauseMs };
    return outcome;
  }

  private *sendEach(worker: MessageByMessageActionWorker, batch: readonly BatchEntry[]): Generator<Sleep, CommitCode> {
    let retriedLocally = false;
    for (let index = 0; index < batch.length;) {
      if (this.state !== 'ready') yield* this.prepare();
      if (this.state === 'ready') {
        const outcome = yield* this.settled(() => worker.sendInTransaction(batch[index].args));
        if (outcome === 'suspended') this.enterRetry();
        else if (outcome === 'disable') this.state = 'disabled';
        else this.resumeInRow = 0;
      }
      const code = this.stateCode();
      if (code === 'suspended' && !retriedLocally) {
        retriedLocally = true;
        yield { sleepMs: LOCAL_RETRY_MS };
        continue;
      }
      if (code !== 'ok') return code;
      retriedLocally = false;
      index++;
    }
    return this.stateCode();
  }

  private *tryCommit(batch: readonly BatchEntry[], permitSleep: boolean, report: RetryReport): Generator<Sleep, CommitCode> {
    yield* this.prepare(permitSleep, report);
    if (this.state !== 'ready') return this.stateCode();
    const worker = this.ensureWorker();
    if ('sendInTransaction' in worker) return yield* this.sendEach(worker, batch);
    const outcome = yield* this.transact(batch);
    this.hardFailure = false;
    switch (outcome) {
      case 'suspended':
        this.enterRetry();
        break;
      case 'disable':
        this.state = 'disabled';
        break;
      case 'fail': {
        const status = this.ensureWorker().failureCode?.() ?? RS_RET.DATAFAIL;
        this.services.log(
          3, status,
          `action '${this.name}' (module '${this.moduleDisplayName}') message lost, could not be processed. Check for additional error messages before this one.`,
        );
        this.hardFailure = true;
        return 'datafail';
      }
      default:
        this.resumeInRow = 0;
    }
    return this.stateCode();
  }

  private *removeHardErrors(batch: readonly BatchEntry[]): Generator<Sleep, { readonly pending: BatchEntry[]; readonly allSuspendedSlept: boolean }> {
    const pending: BatchEntry[] = [];
    let allSuspendedSlept = true;
    for (let index = 0; index < batch.length; index++) {
      const entry = batch[index];
      this.resumeInRow = 0;
      const report = freshReport();
      let code = yield* this.tryCommit([entry], false, report);
      if (report.sleepDeferred) {
        yield* this.sleepBeforeRetryingTransaction();
        report.slept = true;
        report.sleepDeferred = false;
        code = yield* this.tryCommit([entry], false, report);
        if (report.sleepDeferred) {
          pending.push(...batch.slice(index));
          return { pending, allSuspendedSlept: true };
        }
      }
      if (code === 'suspended') {
        if (!report.slept) allSuspendedSlept = false;
        pending.push(entry);
      } else if (code !== 'ok') {
        this.writeErrorFile(this.statusOf(code), [entry]);
      }
    }
    return { pending, allSuspendedSlept };
  }

  *commit(): Generator<Sleep, void> {
    if (!this.transactional || this.preparingMessage) return;
    const batch = this.batch;
    this.batch = [];
    if (this.state === 'disabled' || batch.length === 0) return;
    if (this.state === 'suspended') {
      this.writeErrorFile(RS_RET.OK_VALUE, batch);
      return;
    }
    let code = yield* this.tryCommit(batch, true, freshReport());
    if (code === 'ok') return;
    let pending = batch;
    let sleepBeforeRetry = false;
    if (batch.length === 1) {
      if (code === 'datafail') return;
      sleepBeforeRetry = code === 'suspended';
    } else {
      const split = yield* this.removeHardErrors(batch);
      pending = split.pending;
      sleepBeforeRetry = pending.length > 0 && !split.allSuspendedSlept;
    }
    if (pending.length === 0) return;
    for (let done = false; !done;) {
      if (sleepBeforeRetry) {
        yield* this.sleepBeforeRetryingTransaction();
        sleepBeforeRetry = false;
      }
      code = yield* this.tryCommit(pending, true, freshReport());
      if (code === 'suspended') {
        const report = freshReport();
        yield* this.retryLoop(true, report);
        const resumed = this.stateCode();
        if (resumed !== 'ok') {
          this.writeErrorFile(resumed === 'disabled' ? RS_RET.DISABLE_ACTION : RS_RET.SUSPENDED, pending);
          done = true;
        } else {
          sleepBeforeRetry = !report.slept;
        }
        continue;
      }
      done = true;
    }
  }

  private render(message: RsyslogMessage): ActionArguments {
    const strings: string[] = [];
    const json: unknown[] = [];
    const context = this.services.renderContext();
    for (const binding of this.definition.templates) {
      if (binding.template === null) {
        strings.push('');
        json.push(message);
      } else if (binding.request.asJson === true) {
        strings.push('');
        json.push(renderTemplateJson(binding.template, message, context));
      } else {
        strings.push(renderTemplate(binding.template, message, context));
        json.push(null);
      }
    }
    return { strings, json };
  }

  private suspendNow(): void {
    const options = this.definition.options;
    let duration = options.resumeInterval * (Math.floor(this.retriesInRow / 10) + 1);
    if (options.resumeIntervalMax > 0 && duration > options.resumeIntervalMax) duration = options.resumeIntervalMax;
    const nowMs = this.services.host.clock.wallMs();
    this.resumeAtSeconds = Math.floor(nowMs / 1000) + duration;
    this.state = 'suspended';
    this.counters.suspendedDuration += duration;
    if (this.retriesInRow === 0) this.counters.suspended++;
    if (options.reportSuspensionContinuation || (options.reportSuspension && this.retriesInRow === 0)) {
      const offset = this.services.renderContext().now().offsetHour * 60 + this.services.renderContext().now().offsetMinute;
      const sign = this.services.renderContext().now().offsetMode === '-' ? -1 : 1;
      this.services.log(
        4, RS_RET.SUSPENDED,
        `action '${this.name}' suspended (module '${this.moduleDisplayName}'), next retry is ${ctime(this.resumeAtSeconds * 1000, sign * offset)}, retry nbr ${this.retriesInRow}. There should be messages before this one giving the reason for suspension.`,
      );
    }
  }

  get isWaitingToRetry(): boolean {
    return this.state === 'suspended' || this.state === 'retry';
  }

  retryAtNextMessage(): void {
    this.resumeAtSeconds = 0;
  }

  private enterRetry(): void {
    const options = this.definition.options;
    this.state = 'retry';
    if (options.reportSuspension) {
      this.services.log(
        4, RS_RET.SUSPENDED,
        `action '${this.name}' suspended (module '${this.moduleDisplayName}'), retry ${this.retriesInRow}. There should be messages before this one giving the reason for suspension.`,
      );
    }
    this.resumeInRow++;
  }

  private *retryLoop(permitSleep: boolean, report: RetryReport): Generator<Sleep, void> {
    const options = this.definition.options;
    let attempts = 0;
    report.slept = false;
    report.sleepDeferred = false;
    while (this.state === 'retry') {
      let outcome = yield* this.settled(() => this.ensureWorker().tryResume?.() ?? 'ok');
      let treatOkAsSuspended = false;
      if (this.resumeInRow > 9 && this.resumeInRow % 10 === 0) {
        treatOkAsSuspended = true;
        this.resumeInRow = 0;
        outcome = 'suspended';
      }
      if (outcome === 'ok' && !treatOkAsSuspended) {
        this.counters.resumed++;
        if (options.reportSuspension) {
          this.services.log(6, RS_RET.RESUMED, `action '${this.name}' resumed (module '${this.moduleDisplayName}')`);
        }
        this.state = 'ready';
      } else if (outcome === 'suspended') {
        if (options.resumeRetryCount !== -1 && attempts >= options.resumeRetryCount) {
          this.suspendNow();
          if (this.retriesInRow < 20) this.retriesInRow++;
        } else if (!permitSleep) {
          report.sleepDeferred = true;
          return;
        } else {
          attempts++;
          report.slept = true;
          yield { sleepMs: options.resumeInterval * 1000 };
        }
      } else if (outcome === 'disable') {
        this.state = 'disabled';
      }
    }
    if (this.state === 'ready') this.retriesInRow = 0;
  }

  private *prepare(permitSleep = true, report: RetryReport = freshReport()): Generator<Sleep, void> {
    if (this.state === 'disabled') return;
    this.ensureWorker();
    if (this.state === 'suspended' && this.nowSeconds() >= this.resumeAtSeconds) this.state = 'retry';
    if (this.state === 'retry') yield* this.retryLoop(permitSleep, report);
    if (this.state === 'ready' && this.definition.options.externalStateFile !== null) {
      if (this.externalStateSuspends()) yield* this.externalStateRetryLoop();
      this.state = 'ready';
    }
    if (this.state !== 'ready' || this.hardFailure) return;
    const begun = yield* this.settled(() => this.ensureWorker().beginTransaction?.() ?? 'ok');
    if (begun === 'suspended') this.enterRetry();
    else if (begun === 'disable') this.state = 'disabled';
  }

  private *settled(call: () => ActionProgress): Generator<Sleep, ActionOutcome> {
    for (;;) {
      const progress = call();
      if (progress !== 'wait') return progress;
      yield { sleepMs: PEER_POLL_MS };
    }
  }

  private externalStateSuspends(): boolean {
    const path = this.definition.options.externalStateFile as string;
    const content = this.services.host.files.read(path);
    if (content === null || content.length === 0) return false;
    let text = content.slice(0, 1023);
    for (let index = text.length - 1; index > 0; index--) {
      if (text[index] !== '\n' && text[index] !== '\t' && text[index] !== ' ') break;
      text = text.slice(0, index);
    }
    if (text !== 'SUSPENDED') return false;
    this.services.log(4, RS_RET.SUSPENDED, `action '${this.name}' suspended (module '${this.moduleDisplayName}') by external state file`);
    this.enterRetry();
    return true;
  }

  private *externalStateRetryLoop(): Generator<Sleep, void> {
    const options = this.definition.options;
    let attempts = 0;
    while (this.state === 'retry') {
      if (!this.externalStateSuspends()) {
        if (options.reportSuspension) this.services.log(6, RS_RET.RESUMED, `action '${this.name}' resumed (module '${this.moduleDisplayName}') via external state file`);
        this.state = 'ready';
      } else if (options.resumeRetryCount !== -1 && attempts >= options.resumeRetryCount) {
        this.suspendNow();
        if (this.retriesInRow < 20) this.retriesInRow++;
      } else {
        attempts++;
        yield { sleepMs: options.resumeInterval * 1000 };
      }
    }
    if (this.state === 'ready') this.retriesInRow = 0;
  }

  private writeErrorFile(status: number, entries: readonly BatchEntry[]): void {
    this.counters.failed++;
    const options = this.definition.options;
    const path = options.errorFile;
    if (path === null) return;
    const files = this.services.host.files;
    if (this.errorHandle === null) {
      const opened = files.open(path, {
        mode: 0o660, directoryMode: 0o700, uid: null, gid: null, directoryUid: null, directoryGid: null, createDirectories: false, failOnChownFailure: false,
      });
      if ('error' in opened) {
        this.services.log(3, RS_RET.ERR, `action ${this.name}: error opening error file ${path}: ${opened.error}`);
        return;
      }
      this.errorHandle = opened.handle;
      if (options.errorFileMaxSize > 0) this.errorFileSize = files.statSize(path) ?? 0;
    }
    for (const { args } of entries) {
      const entry: { [key: string]: string | number } = { action: this.name, status };
      args.strings.forEach((text, index) => { entry[`template${index}`] = text; });
      let rendered = `${jsonText(entry)}\n`;
      if (options.errorFileMaxSize > 0) {
        let toWrite = rendered.length;
        if (this.errorFileSize + toWrite > options.errorFileMaxSize) toWrite = options.errorFileMaxSize - this.errorFileSize;
        this.errorFileSize += toWrite;
        rendered = toWrite > 0 ? `${rendered.slice(0, toWrite - 1)}\n` : '';
      }
      if (rendered.length > 0) this.errorHandle.write(rendered);
    }
  }

  private *execute(args: ActionArguments, message: RsyslogMessage): Generator<Sleep, SubmitResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
      yield* this.prepare();
      if (this.state === 'disabled') return 'dropped';
      if (this.state !== 'ready') return this.state === 'suspended' ? 'failed' : 'deferred';
      const worker = this.ensureWorker() as ImmediateActionWorker;
      const outcome = yield* this.settled(() => worker.doAction(args, message));
      switch (outcome) {
        case 'ok':
        case 'discard':
        case 'defer': {
          this.resumeInRow = 0;
          const pauseMs = worker.pauseAfterAction?.() ?? 0;
          if (pauseMs > 0) yield { sleepMs: pauseMs };
          return 'delivered';
        }
        case 'suspended':
          this.enterRetry();
          continue;
        case 'disable':
          this.state = 'disabled';
          return 'dropped';
        default: {
          const status = worker.failureCode?.() ?? RS_RET.DATAFAIL;
          this.services.log(
            3, status,
            `action '${this.name}' (module '${this.moduleDisplayName}') message lost, could not be processed. Check for additional error messages before this one.`,
          );
          return 'dropped';
        }
      }
    }
    yield* this.prepare();
    return this.state === 'suspended' ? 'failed' : 'deferred';
  }

  private *passesOutputRateLimit(): Generator<Sleep, boolean> {
    const output = this.definition.outputLimiter;
    if (output === null) return true;
    const counters = this.counters;
    if (output.shared.outputMode === 'drop') {
      if (output.limiter.admit(this.name)) {
        counters.rateLimitAllowed++;
        return true;
      }
      counters.rateLimitDropped++;
      return false;
    }
    for (;;) {
      const wait = output.limiter.waitMicroseconds();
      if (wait === 0) {
        counters.rateLimitAllowed++;
        return true;
      }
      const sleep = wait > 1_000_000 ? 1_000_000 : wait;
      counters.rateLimitPaced++;
      counters.rateLimitPacedMicroseconds += sleep;
      yield { sleepMs: sleep / 1000 };
    }
  }

  *submit(message: RsyslogMessage, script: ScriptState): Generator<Sleep, SubmitResult> {
    const options = this.definition.options;
    if (this.state === 'disabled') return 'dropped';
    if (options.execOnlyWhenPreviousIsSuspended && !script.previousSuspended) return 'dropped';
    const now = this.nowSeconds();
    const complex = options.execOnlyEveryNthTime > 1 || options.execOnlyOnceEveryInterval > 0;
    const markWindow = Math.floor(this.services.markIntervalSeconds() / 2);
    if (!options.writeAllMarkMessages) {
      if (complex) {
        if (message.mark && now - this.lastMessageSeconds < markWindow) return 'dropped';
      } else {
        if (message.mark && message.receivedAtSeconds - this.lastMessageSeconds < markWindow) return 'dropped';
        this.lastMessageSeconds = message.receivedAtSeconds;
      }
    }
    if (options.execOnlyEveryNthTime > 1) {
      if (options.execOnlyEveryNthTimeTimeout > 0 && now - this.lastOccurrenceSeconds > options.execOnlyEveryNthTimeTimeout) {
        this.skipped = 0;
        this.lastOccurrenceSeconds = now;
      }
      if (this.skipped < options.execOnlyEveryNthTime - 1) {
        this.skipped++;
        return 'dropped';
      }
      this.skipped = 0;
    }
    if (options.execOnlyOnceEveryInterval > 0 && options.execOnlyOnceEveryInterval + this.lastExecutionSeconds > now) return 'dropped';
    this.lastExecutionSeconds = now;
    if (complex) this.lastMessageSeconds = message.receivedAtSeconds;
    this.counters.processed++;
    if (options.queue.type === 'Direct') this.counters.batchesProcessed++;
    if (!(yield* this.passesOutputRateLimit())) return 'dropped';
    const args = this.render(message);
    if (this.transactional) {
      this.batch.push({ args, message });
      this.preparingMessage = true;
      yield* this.prepare();
      this.preparingMessage = false;
      const collected = COLLECTED_AS[this.stateCode()];
      script.previousSuspended = collected === 'deferred' || collected === 'failed';
      return collected;
    }
    const result = yield* this.execute(args, message);
    script.previousSuspended = result === 'deferred' || result === 'failed';
    return result;
  }
}
