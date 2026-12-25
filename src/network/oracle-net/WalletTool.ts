import { AUTO_LOGIN_FILE, WALLET_FILE, emptyWallet, parseWallet, sealWallet, type Wallet } from './OracleWallet';

export interface WalletHost {
  read(path: string): string | null;
  write(path: string, content: string, secret: boolean): boolean;
  makeDirectory(path: string): boolean;
  remove(path: string): void;
  nowMs(): number;
}

export interface WalletToolResult {
  readonly output: string;
  readonly exitCode: number;
}

export const WRONG_PASSWORD = 'oracle.security.crypto.core.CipherException: Invalid padding string (or incorrect password)';
export const WALLET_PROMPTS = {
  existing: 'Enter wallet password:   ', chosen: 'Enter password:   ', repeated: 'Enter password again:   ',
  secret: 'Enter your secret/Password:   ', secretAgain: 'Re-enter your secret/Password:   ',
} as const;

export const WEAK_PASSWORD = 'PKI-01002: Invalid password. Passwords must have a minimum length of eight characters and contain alphabetic characters combined with numbers or special characters. ';
export const MISMATCHED_PASSWORDS = 'PKI-01003: Passwords did not match. ';
export const MISMATCHED_SECRETS = 'PKI-03003: Secrets did not match. ';
const SEALED_BYTES = { password: 149, autoLogin: 194 } as const;
const PASSWORD_ATTEMPTS = 3;
const MINIMUM_PASSWORD = 8;
const TOOL_RELEASE = ['Release 19.0.0.0.0 - Production', 'Version 19.3.0.0.0', 'Copyright (c) 2004, 2019, Oracle and/or its affiliates. All rights reserved.', ''];

export function option(args: readonly string[], name: string): string | undefined {
  const index = args.findIndex((argument) => argument.toLowerCase() === name.toLowerCase());
  return index < 0 ? undefined : args[index + 1];
}

export function flag(args: readonly string[], name: string): boolean {
  return args.some((argument) => argument.toLowerCase() === name.toLowerCase());
}

export function toolBanner(tool: string): string[] {
  return TOOL_RELEASE.map((line, index) => (index === 0 ? `${tool} ${line}` : line));
}

export class WalletConsole {
  private readonly lines: string[] = [];
  private readonly answers: string[];

  constructor(stdin: string | undefined) {
    this.answers = stdin === undefined || stdin === '' ? [] : stdin.replace(/\n$/, '').split('\n');
  }

  say(...lines: readonly string[]): void {
    this.lines.push(...lines);
  }

  ask(prompt: string): string | null {
    this.say(prompt);
    return this.answers.shift() ?? null;
  }

  choosePassword(): string | null {
    for (let attempt = 0; attempt < PASSWORD_ATTEMPTS; attempt++) {
      const chosen = this.ask(WALLET_PROMPTS.chosen);
      if (chosen === null) return null;
      if (!acceptablePassword(chosen)) { this.say(WEAK_PASSWORD); continue; }
      if (this.ask(WALLET_PROMPTS.repeated) === chosen) return chosen;
      this.say(MISMATCHED_PASSWORDS);
    }
    return null;
  }

  chooseSecret(): string | null {
    for (let attempt = 0; attempt < PASSWORD_ATTEMPTS; attempt++) {
      const chosen = this.ask(WALLET_PROMPTS.secret);
      if (chosen === null) return null;
      if (this.ask(WALLET_PROMPTS.secretAgain) === chosen) return chosen;
      this.say(MISMATCHED_SECRETS);
    }
    return null;
  }

  finish(tool: string, exitCode: number, quiet: boolean): WalletToolResult {
    return { output: [...(quiet ? [] : toolBanner(tool)), ...this.lines].join('\n'), exitCode };
  }
}

export function chosenPasswordRefusal(password: string): string | null {
  return acceptablePassword(password) ? null : WEAK_PASSWORD;
}

export function acceptablePassword(password: string): boolean {
  return password.length >= MINIMUM_PASSWORD && /[A-Za-z]/.test(password) && /[^A-Za-z]/.test(password);
}

export class WalletDirectory {
  constructor(private readonly host: WalletHost, readonly path: string) {}

  private get protectedFile(): string { return `${this.path}/${WALLET_FILE}`; }
  private get autoLoginFile(): string { return `${this.path}/${AUTO_LOGIN_FILE}`; }

  get exists(): boolean { return this.host.read(this.protectedFile) !== null || this.opensAlone; }
  get opensAlone(): boolean { return this.host.read(this.autoLoginFile) !== null; }
  get autoLoginOnly(): boolean { return this.opensAlone && this.host.read(this.protectedFile) === null; }

  openAlone(): Wallet | null {
    return parseWallet(this.host.read(this.autoLoginFile));
  }

  open(password: string | null): Wallet | null {
    return parseWallet(this.host.read(this.protectedFile), password);
  }

  create(password: string | null, autoLogin: boolean): boolean {
    if (!this.host.makeDirectory(this.path)) return false;
    return this.save(emptyWallet(password), password, autoLogin);
  }

  save(wallet: Wallet, password: string | null, autoLogin = this.opensAlone): boolean {
    const sealed = password === null || this.write(this.protectedFile, wallet, password, SEALED_BYTES.password);
    return sealed && (!autoLogin || this.write(this.autoLoginFile, wallet, null, SEALED_BYTES.autoLogin));
  }

  closeAutoLogin(): void { this.erase(this.autoLoginFile); }

  erasePassword(): void { this.erase(this.protectedFile); }

  private write(path: string, wallet: Wallet, password: string | null, bytes: number): boolean {
    if (!this.host.write(path, sealWallet(wallet, password, bytes), true)) return false;
    if (this.host.read(`${path}.lck`) === null) this.host.write(`${path}.lck`, '', true);
    return true;
  }

  private erase(path: string): void { this.host.remove(path); }
}
