import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

setFlagsFromString('--expose-gc');

const ROUNDS = 3;

export const collectNow = runInNewContext('gc') as () => void;

export async function collectGarbage(): Promise<void> {
  for (let round = 0; round < ROUNDS; round++) {
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    collectNow();
  }
}

export async function buffersHeld(): Promise<number> {
  await collectGarbage();
  return process.memoryUsage().arrayBuffers;
}

export interface Held<T> {
  readonly bytes: number;
  readonly outsideTheHeap: number;
  readonly value: T;
}

export async function heldBy<T>(make: () => T | Promise<T>): Promise<Held<T>> {
  await collectGarbage();
  const before = process.memoryUsage();
  const value = await make();
  await collectGarbage();
  const after = process.memoryUsage();
  return { bytes: after.heapUsed - before.heapUsed, outsideTheHeap: after.external - before.external, value };
}
