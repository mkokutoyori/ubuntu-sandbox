export class UfwError extends Error {}

export class UfwSyntaxError extends Error {}

export interface PythonFrame {
  readonly file: string;
  readonly line: number;
  readonly within: string;
  readonly code: string;
}

export class UfwCrash extends Error {
  constructor(readonly frames: readonly PythonFrame[], problem: string) { super(problem); }

  get traceback(): string {
    return [
      'Traceback (most recent call last):',
      ...this.frames.flatMap(({ file, line, within, code }) => [`  File "${file}", line ${line}, in ${within}`, `    ${code}`]),
      this.message,
    ].join('\n');
  }
}
