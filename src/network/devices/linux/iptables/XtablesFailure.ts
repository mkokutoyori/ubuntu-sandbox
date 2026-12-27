export interface XtablesResult {
  readonly output: string;
  readonly exitCode: number;
}

const EXIT_ONE = 1;
const PARAMETER_PROBLEM = 2;
const VERSION_PROBLEM = 3;
const RESOURCE_PROBLEM = 4;

export class XtablesExit extends Error {
  constructor(readonly result: XtablesResult) { super(result.output); }
}

export class XtablesReporter {
  constructor(readonly program: string, readonly family: 4 | 6, private readonly version: string, private readonly line: number | null = null) {}

  get banner(): string { return `${this.program} v${this.version} (nf_tables)`; }

  parameterText(message: string): string { return `${this.banner}: ${message}\n${this.tryHelp()}`; }

  parameter(message: string): XtablesExit {
    return new XtablesExit({ output: this.parameterText(message), exitCode: PARAMETER_PROBLEM });
  }

  badArgument(word: string): XtablesExit {
    return new XtablesExit({ output: `Bad argument \`${word}'\n${this.tryHelp()}`, exitCode: PARAMETER_PROBLEM });
  }

  otherFamily(): XtablesExit {
    return new XtablesExit(this.line === null ? { output: this.tryHelp(), exitCode: PARAMETER_PROBLEM } : { output: '', exitCode: 0 });
  }

  missingTable(table: string): XtablesExit {
    return new XtablesExit({
      output: `${this.banner}: table '${table}' does not exist\nPerhaps iptables or your kernel needs to be upgraded.`, exitCode: VERSION_PROBLEM,
    });
  }

  notRoot(): XtablesResult {
    return { output: `${this.banner}: Could not fetch rule set generation id: Permission denied (you must be root)\n\n`, exitCode: RESOURCE_PROBLEM };
  }

  refused(reason: string): XtablesResult { return { output: `${this.program}: ${reason}.`, exitCode: EXIT_ONE }; }

  invalid(): XtablesResult {
    return { output: `${this.program}: Invalid argument. Run \`dmesg' for more information.`, exitCode: EXIT_ONE };
  }

  badPolicy(): XtablesResult {
    return { output: `${this.program}: Bad policy name. Run \`dmesg' for more information.`, exitCode: EXIT_ONE };
  }

  kernelFailure(operation: string, reason: string, object: string): XtablesResult {
    const place = this.line === null ? ' ' : `\nline ${this.line}: `;
    return { output: `${this.banner}: ${place}${operation} failed (${reason}): ${object}`, exitCode: RESOURCE_PROBLEM };
  }

  private tryHelp(): string {
    const where = this.line === null ? '' : `Error occurred at line: ${this.line}\n`;
    return `${where}Try \`${this.program} -h' or '${this.program} --help' for more information.`;
  }
}
