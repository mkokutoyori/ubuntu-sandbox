import { useEffect, useReducer } from 'react';

export function useCommitAgainOn(value: unknown): void {
  const [, commitAgain] = useReducer((commits: number) => commits + 1, 0);
  useEffect(() => { commitAgain(); }, [value]);
}
