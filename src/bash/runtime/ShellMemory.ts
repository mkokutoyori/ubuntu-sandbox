export class ShellMemory {
  readonly traps = new Map<string, string>();
  lastBuiltin: string | null = null;

  constructor(readonly login: boolean) {}
}
