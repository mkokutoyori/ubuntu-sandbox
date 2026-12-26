import {
  parseShutdown, SHUTDOWN_USAGE, shutdownEventMessage, UNSPECIFIED_REASON, win32Failure, type ShutdownKind, type ShutdownPlan,
} from './WinShutdown';

const SHUTDOWN_PROGRAM = 'C:\\Windows\\system32\\shutdown.exe';
const WMI_PROVIDER_PROGRAM = 'C:\\Windows\\system32\\wbem\\wmiprvse.exe';
const UPDATE_PROGRAM = 'C:\\Windows\\system32\\svchost.exe';
const INITIATED = 1074;
const REMOTE_GRACE_SECONDS = 1;

const SHUTDOWN_SUBSYSTEM = 'Win32 SystemShutdown module';

export interface PrivilegeExercise { readonly privilege: string; readonly server: string; readonly processName: string }

const shuttingDown = (processName: string): PrivilegeExercise => ({ privilege: 'SeShutdownPrivilege', server: SHUTDOWN_SUBSYSTEM, processName });

export interface PowerControlHost {
  readonly computer: () => string;
  readonly user: () => string;
  readonly exercisePrivilege: (use: PrivilegeExercise) => boolean;
  readonly record: (eventId: number, message: string) => void;
  readonly runRemote: (computer: string, line: string) => { ok: boolean; output?: string };
  readonly requestedRemotely: () => boolean;
  readonly signOut: () => string;
  readonly apply: (kind: ShutdownKind) => void;
  readonly schedule: (run: () => void, ms: number) => symbol;
  readonly cancel: (timer: symbol) => void;
}

export class WindowsPowerControl {
  private pending: symbol | null = null;

  constructor(private readonly host: PowerControlHost) {}

  forget(): void {
    if (this.pending !== null) this.host.cancel(this.pending);
    this.pending = null;
  }

  runShutdown(args: readonly string[]): { output: string; exitCode: number } {
    const failure = (code: number) => ({ output: win32Failure(code), exitCode: code });
    const request = parseShutdown(args);
    switch (request.action) {
      case 'usage': return { output: SHUTDOWN_USAGE, exitCode: 1 };
      case 'refused': return { output: request.output, exitCode: 1 };
      case 'sign-out': return { output: this.host.signOut(), exitCode: 0 };
      default: break;
    }
    if (request.computer !== null && !this.isLocal(request.computer)) return this.forward(request.computer, args);
    if (!this.host.exercisePrivilege(shuttingDown(SHUTDOWN_PROGRAM))) return failure(5);
    if (request.action === 'abort') {
      if (this.pending === null) return failure(1116);
      this.forget();
      return { output: '', exitCode: 0 };
    }
    if (this.pending !== null) return failure(1190);
    this.initiate(SHUTDOWN_PROGRAM, this.host.user(), request.plan);
    return { output: '', exitCode: 0 };
  }

  requestFromCim(kind: ShutdownKind): string | null {
    if (!this.host.exercisePrivilege(shuttingDown(WMI_PROVIDER_PROGRAM))) {
      return `Failed to restart the computer ${this.host.computer()}. Access rights SeShutdownPrivilege cannot be enabled for the calling process.`;
    }
    this.forget();
    this.initiate(WMI_PROVIDER_PROGRAM, this.host.user(), { kind, delaySeconds: 0, reason: UNSPECIFIED_REASON, comment: '' });
    return null;
  }

  restartForUpdates(): void {
    this.forget();
    this.initiate(UPDATE_PROGRAM, 'NT AUTHORITY\\SYSTEM', {
      kind: 'restart', delaySeconds: 0, reason: { title: 'Operating System: Service pack (Planned)', code: '0x80020010' }, comment: '',
    });
  }

  private initiate(program: string, user: string, plan: ShutdownPlan): void {
    this.host.record(INITIATED, shutdownEventMessage(`${program} (${this.host.computer()})`, this.host.computer(), user, plan));
    const delaySeconds = plan.delaySeconds === 0 && this.host.requestedRemotely() ? REMOTE_GRACE_SECONDS : plan.delaySeconds;
    if (delaySeconds === 0) { this.host.apply(plan.kind); return; }
    this.pending = this.host.schedule(() => {
      this.pending = null;
      this.host.apply(plan.kind);
    }, delaySeconds * 1000);
  }

  private forward(computer: string, args: readonly string[]): { output: string; exitCode: number } {
    const at = args.findIndex((arg) => /^[/-]m$/i.test(arg));
    const rest = args.filter((_, index) => index !== at && index !== at + 1).map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg));
    const outcome = this.host.runRemote(computer, `shutdown ${rest.join(' ')}`);
    if (outcome.ok) return { output: outcome.output ?? '', exitCode: 0 };
    if (/denied/i.test(outcome.output ?? '')) return { output: `${computer}: ${win32Failure(5)}`, exitCode: 5 };
    return {
      output: `${computer}: The entered computer name is not valid or remote shutdown is not supported on the target computer. Check the name and then try again or contact your system administrator.(53)`,
      exitCode: 53,
    };
  }

  private isLocal(computer: string): boolean {
    return ['localhost', '.', '127.0.0.1', this.host.computer().toLowerCase()].includes(computer.toLowerCase());
  }
}
