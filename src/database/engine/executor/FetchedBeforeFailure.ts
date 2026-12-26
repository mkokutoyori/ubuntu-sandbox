import type { ResultSet } from './ResultSet';

export interface FetchedBeforeFailure {
  readonly query: unknown;
  readonly result: ResultSet;
}

type FailureOfFetch = { fetchedBefore?: FetchedBeforeFailure };

export function rowsBeforeFailure(failure: unknown): FetchedBeforeFailure | undefined {
  return failure instanceof Error ? (failure as FailureOfFetch).fetchedBefore : undefined;
}

export function noteRowsBeforeFailure(failure: unknown, fetched: FetchedBeforeFailure | undefined): void {
  if (!(failure instanceof Error)) return;
  if (fetched === undefined || fetched.result.rows.length === 0) delete (failure as FailureOfFetch).fetchedBefore;
  else (failure as FailureOfFetch).fetchedBefore = fetched;
}

export function rowsDeliveredBefore(fetched: number, arraySize: number): number {
  const batch = Math.max(arraySize, 2);
  const received = 1 + Math.floor((fetched - 1) / batch) * batch;
  return Math.floor(received / arraySize) * arraySize;
}
