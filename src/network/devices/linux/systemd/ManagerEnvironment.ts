const DEFAULTS: Readonly<Record<string, string>> = {
  LANG: 'C.UTF-8',
  PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin',
};

export const ENVIRONMENT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class ManagerEnvironment {
  private readonly own = new Map<string, string>();

  entries(): Record<string, string> {
    return { ...DEFAULTS, ...Object.fromEntries(this.own) };
  }

  set(assignments: readonly string[]): boolean {
    const pairs = assignments.map((text) => [text.slice(0, Math.max(0, text.indexOf('='))), text.slice(text.indexOf('=') + 1)] as const);
    if (pairs.some(([name]) => !ENVIRONMENT_NAME.test(name))) return false;
    for (const [name, value] of pairs) this.own.set(name, value);
    return true;
  }

  unset(words: readonly string[]): boolean {
    if (words.some((word) => !ENVIRONMENT_NAME.test(word.split('=')[0]))) return false;
    for (const word of words) {
      const [name, ...rest] = word.split('=');
      if (rest.length === 0 || this.own.get(name) === rest.join('=')) this.own.delete(name);
    }
    return true;
  }

  clear(): void {
    this.own.clear();
  }
}
