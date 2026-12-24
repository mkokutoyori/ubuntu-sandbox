export { TestEvaluator, runTest, UNARY_OPS, BINARY_OPS } from './TestEvaluator';
export type { TestFs, TestEnv, TestEvaluation, TestResultKind } from './TestEvaluator';

export { runExpr } from './ExprEvaluator';


export { runSleep } from './Sleep';
export { parseDuration } from './Duration';
export type { SleepResult } from './Sleep';

export { formatTimes, measure, DEFAULT_TIME_FORMAT, POSIX_TIME_FORMAT } from '@/bash/runtime/TimeReport';
export type { TimeMeasurement } from '@/bash/runtime/TimeReport';

export { runWatch, parseWatchArgs } from './WatchRunner';
export type { WatchOptions, WatchResult, WatchRuntime } from './WatchRunner';

export {
  TailCommand, runTail, parseTailArgs, sliceTail, tailHeader,
} from './TailCommand';
export type {
  TailOptions, TailSnapshot, TailSink, TailFollowHandle, TailFs, TailRunResult,
} from './TailCommand';

export {
  cmdZip, cmdUnzip, describeArchiveContent,
} from './ArchiveCommands';
export type { ArchiveFs, ArchiveCtx, CmdResult } from './ArchiveCommands';

export { cmdTar } from './TarCommand';
export { cmdGzip } from './GzipCommand';
