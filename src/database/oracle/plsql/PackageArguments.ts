import type { CallArg } from './PlsqlAst';
import type { PlsqlValue } from './PlsqlValue';

export interface PackageCallSite {
  evaluate(argument: CallArg): PlsqlValue;
  assign(argument: CallArg, value: PlsqlValue): void;
  text(value: PlsqlValue): string;
  typeOf(argument: CallArg): string | null;
}

export type PackageOutcome = { readonly handled: false } | { readonly handled: true; readonly value: PlsqlValue };

export const answered = (value: PlsqlValue = null): PackageOutcome => ({ handled: true, value });

export class PackageArguments {
  constructor(private readonly parameters: readonly string[], private readonly given: readonly CallArg[], private readonly site: PackageCallSite) {}

  has(name: string): boolean {
    return this.argument(name) !== undefined;
  }

  value(name: string): PlsqlValue {
    const given = this.argument(name);
    return given === undefined ? null : this.site.evaluate(given);
  }

  text(name: string): string | null {
    const given = this.value(name);
    return given === null || given === '' ? null : this.site.text(given);
  }

  number(name: string): number | null {
    const given = this.value(name);
    return given === null ? null : Number(given);
  }

  flag(name: string): boolean {
    return this.value(name) === true;
  }

  assign(name: string, result: PlsqlValue): void {
    const target = this.argument(name);
    if (target !== undefined) this.site.assign(target, result);
  }

  private argument(name: string): CallArg | undefined {
    return this.given.find((candidate, index) => (candidate.name === null ? this.parameters[index] === name : candidate.name.toUpperCase() === name));
  }
}
