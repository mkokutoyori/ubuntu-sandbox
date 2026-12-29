import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { AsaFirewall } from '../AsaFirewall';
import type { AsaMode } from '../AsaShell';
import type { AsaCommandForm } from '../AsaRunningState';
import { ASA_ACCESS_DENIED, ASA_ENABLE_PASSWORD_UNSET, ASA_INVALID_PASSWORD } from '../AsaMessages';
import { acceptableAsaPassword, hashedAsaPassword, matchesAsaPassword } from './AsaAdministration';

const ANONYMOUS = 'enable_1';
const HIGHEST = 15;
const TRIES = 3;

const OPEN_TO_ALL: Readonly<Record<AsaCommandForm, readonly string[]>> = {
  show: ['checksum', 'curpriv', 'history', 'pager', 'version'],
  clear: ['pager'],
  configure: ['disable', 'enable', 'end', 'exit', 'help', 'login', 'logout', 'pager', 'quit'],
};

export interface AsaSessionPorts {
  mode(): AsaMode;
  enter(mode: 'exec' | 'privileged'): void;
}

export class AsaSession {
  username = ANONYMOUS;
  level = 1;
  private authenticatedAs?: string;

  constructor(private readonly fw: AsaFirewall, private readonly ports: AsaSessionPorts) {}

  modes(): string {
    const mode = this.ports.mode();
    if (mode === 'exec') return 'P_UNPR';
    return mode === 'privileged' ? 'P_PRIV' : 'P_PRIV P_CONF';
  }

  openAs(user: string): void {
    if (user === '') { this.disable(); return; }
    this.username = user;
    this.authenticatedAs = user;
    this.level = 1;
    this.ports.enter('exec');
    const privilege = this.privilegeOf(user);
    if (this.fw.runningState().execAuthorization?.autoEnable === true && privilege > 1) this.raise(user, privilege);
  }

  enable(level = HIGHEST): void { this.raise(`enable_${this.reached(level)}`, this.reached(level)); }

  disable(): void {
    this.username = ANONYMOUS;
    this.level = 1;
    this.authenticatedAs = undefined;
    this.ports.enter('exec');
  }

  private reached(level: number): number { return this.fw.runningState().commandAuthorization ? level : HIGHEST; }

  private raise(username: string, level: number): void {
    this.username = username;
    this.level = level;
    this.ports.enter(level > 1 ? 'privileged' : 'exec');
  }

  private privilegeOf(user: string): number { return this.fw.runningState().accounts.get(user)?.privilege ?? 1; }

  permits(form: AsaCommandForm, command: string): boolean {
    const { commandAuthorization, commandPrivileges } = this.fw.runningState();
    if (!commandAuthorization) return true;
    const mode = this.ports.mode() === 'exec' || this.ports.mode() === 'privileged' ? 'exec' : this.ports.mode() === 'config' ? 'configure' : 'submode';
    const concerned = commandPrivileges.filter((row) => row.command === command && (row.form === null || row.form === form)
      && (row.mode === null || row.mode === mode));
    const assigned = concerned.find((row) => row.form !== null && row.mode !== null) ?? concerned.find((row) => row.form !== null) ?? concerned[0];
    const required = assigned?.level ?? (OPEN_TO_ALL[form].includes(command) ? 0 : HIGHEST);
    return required <= this.level;
  }

  enablePlan(level: number): CommandInteractionPlan {
    const { enablePasswords, authentication } = this.fw.runningState();
    if (authentication.has('enable')) return this.credentialsPlan(this.authenticatedAs);
    const stored = enablePasswords.get(level);
    if (stored === undefined && level === HIGHEST) return this.firstPasswordPlan();
    return { steps: [this.passwordStep((typed) => stored !== undefined && matchesAsaPassword(stored, typed)), { kind: 'run', run: async () => { this.enable(level); } }] };
  }

  loginPlan(): CommandInteractionPlan { return this.credentialsPlan(undefined); }

  private passwordStep(accepts: (typed: string) => boolean): InteractionStep {
    let tries = 0;
    return {
      kind: 'password', prompt: 'Password: ', storeAs: 'password',
      validate: (typed) => {
        if (accepts(typed)) return { valid: true };
        tries++;
        return { valid: false, errorMessage: tries < TRIES ? ASA_INVALID_PASSWORD : `${ASA_INVALID_PASSWORD}\n${ASA_ACCESS_DENIED}`, maxRetries: TRIES - 1 };
      },
    };
  }

  private credentialsPlan(known: string | undefined): CommandInteractionPlan {
    let user = known ?? '';
    return {
      steps: [
        ...(known === undefined ? [{
          kind: 'text', prompt: 'Username: ', storeAs: 'user', allowEmpty: true,
          validate: (typed: string) => { user = typed.trim(); return { valid: true }; },
        } satisfies InteractionStep] : []),
        this.passwordStep((typed) => this.fw.authenticateAdmin(user, typed)),
        {
          kind: 'run',
          run: async () => {
            this.authenticatedAs = user;
            this.raise(user, this.privilegeOf(user));
          },
        },
      ],
    };
  }

  private firstPasswordPlan(): CommandInteractionPlan {
    let agreed = false;
    return {
      steps: [
        { kind: 'password', prompt: 'Password: ', storeAs: 'ignored' },
        { kind: 'output', lines: [ASA_ENABLE_PASSWORD_UNSET] },
        { kind: 'label', name: 'choose' },
        { kind: 'password', prompt: 'Enter  Password: ', storeAs: 'chosen' },
        { kind: 'password', prompt: 'Repeat Password: ', storeAs: 'repeated' },
        {
          kind: 'run',
          run: async ({ values }) => {
            const chosen = values.get('chosen') ?? '';
            agreed = acceptableAsaPassword(chosen) && chosen === values.get('repeated');
            if (!agreed) return;
            this.fw.runningState().enablePasswords.set(HIGHEST, hashedAsaPassword(chosen));
            this.enable();
          },
        },
        { kind: 'branch', to: () => (agreed ? null : 'choose') },
      ],
    };
  }

  serialPlan(): CommandInteractionPlan | null {
    if (!this.fw.runningState().authentication.has('serial')) return null;
    this.disable();
    let accepted = false;
    return {
      steps: [
        { kind: 'label', name: 'ask' },
        { kind: 'text', prompt: 'Username: ', storeAs: 'user', allowEmpty: true },
        { kind: 'password', prompt: 'Password: ', storeAs: 'password' },
        {
          kind: 'run',
          run: async ({ values, output }) => {
            const user = (values.get('user') ?? '').trim();
            accepted = this.fw.authenticateAdmin(user, values.get('password') ?? '');
            if (accepted) this.openAs(user);
            else output(ASA_INVALID_PASSWORD);
          },
        },
        { kind: 'branch', to: () => (accepted ? null : 'ask') },
      ],
    };
  }
}
