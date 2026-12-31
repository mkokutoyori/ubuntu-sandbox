import { compileAsaRegex } from './AsaRegex';

export interface PatternReference { readonly name: string; readonly classed: boolean }

export interface AsaRegexClass { readonly id: number; readonly name: string; description?: string; readonly regexes: string[] }

export const renderPattern = ({ name, classed }: PatternReference): string => `regex ${classed ? 'class ' : ''}${name}`;

export class AsaPatterns {
  readonly classes = new Map<string, AsaRegexClass>();
  private readonly regexes = new Map<string, { readonly text: string; readonly expression: RegExp }>();

  names(): readonly string[] { return [...this.regexes.keys()]; }

  has(name: string): boolean { return this.regexes.has(name); }

  define(name: string, typed: string): boolean {
    const text = typed.replace(/^"(.*)"$/, '$1');
    const expression = compileAsaRegex(text);
    if (expression === undefined) return false;
    this.regexes.set(name, { text, expression });
    return true;
  }

  forget(name: string): void { this.regexes.delete(name); }

  belongsToClass(name: string): boolean { return [...this.classes.values()].some(({ regexes }) => regexes.includes(name)); }

  knows({ name, classed }: PatternReference): boolean { return classed ? this.classes.has(name) : this.regexes.has(name); }

  matches({ name, classed }: PatternReference, text: string): boolean {
    if (!classed) return this.regexes.get(name)?.expression.test(text) === true;
    return this.classes.get(name)?.regexes.some((each) => this.matches({ name: each, classed: false }, text)) === true;
  }

  lines(): string[] { return [...this.regexes].map(([name, { text }]) => `regex ${name} "${text}"`); }

  clear(): void {
    this.regexes.clear();
    this.classes.clear();
  }
}
