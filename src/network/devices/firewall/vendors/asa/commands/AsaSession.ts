import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { AsaFirewall } from '../AsaFirewall';
import type { AccountedSession } from '../aaa/AsaAaaServers';
import type { AsaMode } from '../AsaShell';
import type { AsaCommandForm } from '../AsaRunningState';
import { ASA_ACCESS_DENIED, ASA_ENABLE_PASSWORD_UNSET, ASA_INVALID_PASSWORD } from '../AsaMessages';
import { acceptableAsaPassword, hashedAsaPassword, matchesAsaPassword } from '../accounts/AsaSecrets';

const ANONYMOUS = 'enable_1';
const HIGHEST = 15;
const TRIES = 3;
const NO_ADDRESS = '0.0.0.0';

const OPEN_TO_ALL: Readonly<Record<AsaCommandForm, readonly string[]>> = {
  show: ['checksum', 'curpriv', 'history', 'pager', 'version'],
  clear: ['pager'],
  configure: ['disable', 'enable', 'end', 'exit', 'help', 'login', 'logout', 'pager', 'quit'],
};

export interface AsaSessionPorts {
  mode(): AsaMode;
  enter(mode: 'exec' | 'privileged'): void;
  attended(): boolean;
}

export class AsaSession {
  username = ANONYMOUS;
  level = 1;
  private authenticatedAs?: string;
  private enabledUnder?: AccountedSession;
  private serialSession?: AccountedSession;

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
    const admission = this.fw.administrators().admissionOf(user);
    const privilege = admission === undefined ? this.localPrivilege(user) : admission.privilege ?? 1;
    if (this.fw.runningState().execAuthorization?.autoEnable === true && privilege > 1 && admission?.enables !== false) this.raise(user, privilege);
  }

  enable(level = HIGHEST): void { this.raise(`enable_${this.reached(level)}`, this.reached(level)); }

  disable(): void {
    this.fw.administrators().closed('enable', this.enabledUnder);
    this.enabledUnder = undefined;
    this.announceLevel(this.username, this.level, 1);
    this.username = ANONYMOUS;
    this.level = 1;
    this.authenticatedAs = undefined;
    this.ports.enter('exec');
  }

  leaveSerial(): void {
    this.fw.administrators().closed('serial', this.serialSession);
    this.serialSession = undefined;
  }

  private reached(level: number): number { return this.fw.runningState().commandAuthorization === null ? HIGHEST : level; }

  private raise(username: string, level: number): void {
    this.announceLevel(username, this.level, level);
    this.username = username;
    this.level = level;
    this.ports.enter(level > 1 ? 'privileged' : 'exec');
    this.enabledUnder ??= this.ports.attended() ? this.fw.administrators().opened('enable', username, NO_ADDRESS) : undefined;
  }

  private announceLevel(user: string, from: number, to: number): void {
    if (from !== to && this.ports.attended()) this.fw.logNumbered('502103', `User priv level changed: Uname: ${user} From: ${from} To: ${to}`);
  }

  private localPrivilege(user: string): number { return this.fw.runningState().accounts.get(user)?.privilege ?? 1; }

  permits(form: AsaCommandForm, command: string): boolean {
    const { commandAuthorization } = this.fw.runningState();
    if (commandAuthorization === null) return true;
    return this.requiredLevel(form, command) <= this.level;
  }

  requiredLevel(form: AsaCommandForm, command: string): number {
    const { commandPrivileges } = this.fw.runningState();
    const mode = this.ports.mode() === 'exec' || this.ports.mode() === 'privileged' ? 'exec' : this.ports.mode() === 'config' ? 'configure' : 'submode';
    const concerned = commandPrivileges.filter((row) => row.command === command && (row.form === null || row.form === form)
      && (row.mode === null || row.mode === mode));
    const assigned = concerned.find((row) => row.form !== null && row.mode !== null) ?? concerned.find((row) => row.form !== null) ?? concerned[0];
    return assigned?.level ?? (OPEN_TO_ALL[form].includes(command) ? 0 : HIGHEST);
  }

  enablePlan(level: number): CommandInteractionPlan {
    const { enablePasswords, authentication } = this.fw.runningState();
    if (authentication.has('enable')) return this.credentialsPlan('enable', this.authenticatedAs);
    const stored = enablePasswords.get(level);
    if (stored === undefined && level === HIGHEST) return this.firstPasswordPlan();
    return { steps: [this.passwordStep((typed) => stored !== undefined && matchesAsaPassword(stored, typed)), { kind: 'run', run: async () => { this.enable(level); } }] };
  }

  loginPlan(): CommandInteractionPlan { return this.credentialsPlan('login', undefined); }

  changePasswordPlan(change: (old: string, fresh: string) => string, old?: string): CommandInteractionPlan {
    return {
      steps: [
        ...(old === undefined ? [{ kind: 'password', prompt: 'Old password: ', storeAs: 'old' } satisfies InteractionStep] : []),
        { kind: 'password', prompt: 'New password: ', storeAs: 'fresh' },
        { kind: 'run', run: async ({ values, output }) => { const answer = change(old ?? values.get('old') ?? '', values.get('fresh') ?? ''); if (answer !== '') output(answer); } },
      ],
    };
  }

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

  private credentialsPlan(purpose: 'enable' | 'login', known: string | undefined): CommandInteractionPlan {
    let tries = 0;
    let settled = false;
    return {
      steps: [
        ...(known === undefined ? [{ kind: 'text', prompt: 'Username: ', storeAs: 'user', allowEmpty: true } satisfies InteractionStep] : []),
        { kind: 'label', name: 'ask' },
        { kind: 'password', prompt: 'Password: ', storeAs: 'password' },
        {
          kind: 'run',
          run: async ({ values, output }) => {
            const user = known ?? (values.get('user') ?? '').trim();
            const password = values.get('password') ?? '';
            const admission = purpose === 'enable'
              ? await this.fw.administrators().authenticate('enable', user, password, NO_ADDRESS)
              : this.fw.authenticateAdmin(user, password) ? { user, enters: true, enables: true, privilege: this.localPrivilege(user) } : null;
            if (admission === null) {
              output(ASA_INVALID_PASSWORD);
              settled = ++tries >= TRIES;
              if (settled) output(ASA_ACCESS_DENIED);
              return;
            }
            settled = true;
            if (!admission.enables) { output(ASA_ACCESS_DENIED); return; }
            this.authenticatedAs = user;
            this.raise(user, this.fw.administrators().enableLevel(admission));
          },
        },
        { kind: 'branch', to: () => (settled ? null : 'ask') },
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
    this.leaveSerial();
    if (!this.fw.runningState().authentication.has('serial')) {
      const lines = this.fw.bannerLines('motd', 'exec');
      return lines.length === 0 ? null : { steps: [{ kind: 'output', lines }] };
    }
    this.disable();
    let accepted = false;
    return {
      steps: [
        { kind: 'output', lines: this.fw.bannerLines('motd', 'login') },
        { kind: 'label', name: 'ask' },
        { kind: 'text', prompt: 'Username: ', storeAs: 'user', allowEmpty: true },
        { kind: 'password', prompt: 'Password: ', storeAs: 'password' },
        {
          kind: 'run',
          run: async ({ values, output }) => {
            const user = (values.get('user') ?? '').trim();
            const admission = await this.fw.administrators().authenticate('serial', user, values.get('password') ?? '', NO_ADDRESS);
            accepted = admission !== null;
            if (accepted) {
              this.openAs(user);
              this.serialSession = this.fw.administrators().opened('serial', user, NO_ADDRESS);
              output(this.fw.bannerLines('exec').join('\n'));
            } else output(ASA_INVALID_PASSWORD);
          },
        },
        { kind: 'branch', to: () => (accepted ? null : 'ask') },
      ],
    };
  }
}
