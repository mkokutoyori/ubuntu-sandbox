const DEGREE = 63;
const SEPARATION = 1;
const SHUFFLE_SIZE = 512;
const DIVISOR = 0x7fffffff + 1;
const ZERO_SEED = 123459876;

function goodSeed(previous: number): number {
  const start = previous === 0 ? ZERO_SEED : previous | 0;
  const high = Math.trunc(start / 127773);
  const low = start % 127773;
  const next = (16807 * low - 2836 * high) | 0;
  return (next < 0 ? next + 0x7fffffff : next) >>> 0;
}

export class GawkRandom {
  private readonly state = new Uint32Array(DEGREE);
  private front = 0;
  private rear = 0;
  private shuffled: number[] | null = null;
  private picked = 0;

  constructor(seed = 1) {
    this.seed(seed);
  }

  seed(seed: number): void {
    this.state[0] = seed >>> 0;
    for (let at = 1; at < DEGREE; at++) this.state[at] = goodSeed(this.state[at - 1]);
    this.front = SEPARATION;
    this.rear = 0;
    this.shuffled = null;
    for (let turn = 0; turn < 10 * DEGREE; turn++) this.draw();
  }

  private feedback(): number {
    this.state[this.front] = (this.state[this.front] + this.state[this.rear]) >>> 0;
    const drawn = (this.state[this.front] >>> 1) & 0x7fffffff;
    this.front = (this.front + 1) % DEGREE;
    this.rear = (this.rear + 1) % DEGREE;
    return drawn;
  }

  private draw(): number {
    if (this.shuffled === null) {
      this.shuffled = Array.from({ length: SHUFFLE_SIZE }, () => this.feedback());
      this.picked = this.feedback();
    }
    const next = this.feedback();
    const at = this.picked & (SHUFFLE_SIZE - 1);
    this.picked = this.shuffled[at];
    this.shuffled[at] = next;
    return this.picked;
  }

  next(): number {
    for (;;) {
      const first = this.draw();
      const second = this.draw();
      const value = 0.5 + (first / DIVISOR + second) / DIVISOR - 0.5;
      if (value !== 1) return value;
    }
  }
}
