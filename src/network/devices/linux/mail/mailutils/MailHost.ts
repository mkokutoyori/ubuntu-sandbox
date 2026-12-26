export type FileFailure = 'ENOENT' | 'EACCES' | 'EISDIR' | 'ENOTDIR' | 'ENOSPC';

export interface MailHost {
  readonly user: string;
  readonly interactive: boolean;
  readonly hasTerminal: boolean;
  readonly columns: number;
  readonly lines: number;
  mailDomain(): string;
  homeOf(user: string): string | null;
  environment(name: string): string | undefined;
  absolute(path: string): string;
  changeDirectory(path: string): string | null;
  read(path: string): string | { readonly failure: FileFailure };
  write(path: string, text: string, append: boolean): FileFailure | null;
  isExecutable(path: string): boolean;
  sendmail(args: readonly string[], message: string): { readonly stderr: string; readonly exitCode: number };
  shell(command: string, input?: string): string;
  localTime(format: string): string;
  nowSeconds(): number;
  readonly pid: number;
}
