import type { LinuxPam, PamSyslogIdentity } from '@/network/devices/linux/pam/LinuxPam';
import type { PamTransaction } from '@/network/devices/linux/pam/PamTransaction';
import { PamServiceSession } from '@/network/devices/linux/pam/PamServiceSession';
import type { LinuxPamHost, PamProcessState } from '@/network/devices/linux/pam/PamLinuxHost';
import { PamReturn, pamStrError } from '@/network/devices/linux/pam/PamReturnCode';
import type { AccountLifecycleVerdict, AskKeyboardInteractive, KeyboardInteractiveChallenge, SshPeer } from '../auth/ISshAuthMethod';

const SSHD_SERVICE = 'sshd';
const SSHD_TTY = 'ssh';
const ROOT_CALLER = { uid: 0, euid: 0, loginName: '' };
const FAKE_PASSWORD_JUNK = '\b\n\r\x7fINCORRECT';

const fakePassword = (typed: string): string =>
  Array.from(typed, (_, index) => FAKE_PASSWORD_JUNK[index % FAKE_PASSWORD_JUNK.length]).join('');

export class SshdPam {
  private readonly connections = new Map<string, PamServiceSession>();

  constructor(
    private readonly pam: LinuxPam,
    private readonly identity: (peer: SshPeer) => PamSyslogIdentity,
    private readonly permitEmptyPasswords: () => boolean,
    private readonly accountIsValid: (user: string, address: string) => boolean,
    private readonly rootMayLogIn: () => boolean,
    private readonly reportError: (text: string, peer: SshPeer) => void,
  ) {}

  private key(peer: SshPeer): string {
    return `${peer.ip}:${peer.port ?? 0}`;
  }

  private openConnection(user: string, peer: SshPeer): PamServiceSession {
    return new PamServiceSession(this.pam, SSHD_SERVICE, { caller: ROOT_CALLER, identity: this.identity(peer), daemon: true }, { user, rhost: peer.ip, tty: SSHD_TTY });
  }

  private connectionFor(user: string, peer: SshPeer): PamServiceSession {
    const key = this.key(peer);
    let connection = this.connections.get(key);
    if (connection === undefined || connection.user !== user) {
      connection?.end();
      connection = this.openConnection(user, peer);
      this.connections.set(key, connection);
    }
    return connection;
  }

  private disguises(user: string, peer: SshPeer): boolean {
    return !this.accountIsValid(user, peer.ip) || (user === 'root' && !this.rootMayLogIn());
  }

  private authenticateAs(user: string, answers: () => string | null, peer: SshPeer | undefined): boolean {
    const effectivePeer: SshPeer = peer ?? { ip: '', port: undefined };
    const connection = peer === undefined
      ? this.openConnection(user, effectivePeer)
      : this.connectionFor(user, effectivePeer);
    if (connection.maxTriesReached) return false;
    const fake = this.disguises(user, effectivePeer);
    const code = connection.authenticate(fake ? () => fakePassword(answers() ?? '') : answers, this.permitEmptyPasswords());
    if (peer === undefined) connection.end();
    return code === PamReturn.SUCCESS && !fake;
  }

  private async converseAs(user: string, ask: AskKeyboardInteractive, peer: SshPeer): Promise<boolean> {
    const connection = this.connectionFor(user, peer);
    if (connection.maxTriesReached) return false;
    const fake = this.disguises(user, peer);
    let informed = false;
    const code = await connection.converse(async (prompt, echo) => {
      const answers = await ask({ name: '', instruction: '', prompts: [{ prompt, echo }] });
      const answer = answers?.[0] ?? null;
      return fake && answer !== null ? fakePassword(answer) : answer;
    }, async (text) => {
      informed = true;
      await ask({ name: '', instruction: text, prompts: [] });
    }, this.permitEmptyPasswords());
    if (code !== PamReturn.SUCCESS && !informed) {
      this.reportError(`PAM: ${pamStrError(code)} for ${this.accountIsValid(user, peer.ip) ? '' : 'illegal user '}${user} from ${peer.ip}`, peer);
    }
    return code === PamReturn.SUCCESS && !fake;
  }

  isPasswordAuthenticationOpen(peer: SshPeer | undefined): boolean {
    if (peer === undefined) return true;
    return !(this.connections.get(this.key(peer))?.maxTriesReached ?? false);
  }

  authenticatePassword(user: string, password: string, peer: SshPeer | undefined): boolean {
    return this.authenticateAs(user, () => password, peer);
  }

  refuseThroughPam(user: string, password: string, peer: SshPeer | undefined): void {
    this.authenticateAs(user, () => password, peer);
  }

  challenge(peer: SshPeer | undefined): KeyboardInteractiveChallenge {
    return {
      device: 'pam',
      name: '',
      instruction: '',
      prompts: [{ prompt: 'Password: ', echo: false }],
      converse: async (user, ask) => this.converseAs(user, ask, peer ?? { ip: '', port: undefined }),
      verify: (user, responses) => {
        let index = 0;
        return this.authenticateAs(user, () => responses[index++] ?? '', peer);
      },
    };
  }

  account(user: string, peer: SshPeer | undefined): AccountLifecycleVerdict {
    const effectivePeer: SshPeer = peer ?? { ip: '', port: undefined };
    const connection = peer === undefined
      ? this.openConnection(user, effectivePeer)
      : this.connectionFor(user, effectivePeer);
    const code = connection.account();
    const results = connection.transaction.handle.moduleResults;
    const messages = connection.takeLoginMessages();
    if (peer === undefined) connection.end();
    if (code === PamReturn.SUCCESS) {
      connection.accountMessages = messages;
      return { ok: true, messages };
    }
    if (code === PamReturn.NEW_AUTHTOK_REQD) return { ok: false, kind: 'password-expired', messages };
    const expired = results.some((result) => result.code === PamReturn.ACCT_EXPIRED);
    return { ok: false, kind: expired ? 'account-expired' : 'pam-denied', messages, detail: pamStrError(code) };
  }

  openSession(user: string, peer: SshPeer): PamProcessState {
    const connection = this.connectionFor(user, peer);
    connection.openSession();
    return connection.transaction.handle.host.process;
  }

  sessionMessages(peer: SshPeer): readonly string[] {
    const connection = this.connections.get(this.key(peer));
    return connection === undefined ? [] : [...connection.accountMessages, ...connection.sessionMessages];
  }

  closeSession(peer: SshPeer): void {
    this.connections.get(this.key(peer))?.closeSession();
  }

  takeLoginMessages(peer: SshPeer): string[] {
    return this.connections.get(this.key(peer))?.takeLoginMessages() ?? [];
  }

  transactionFor(peer: SshPeer): PamTransaction<LinuxPamHost> | null {
    return this.connections.get(this.key(peer))?.transaction ?? null;
  }

  end(peer: SshPeer): void {
    const key = this.key(peer);
    this.connections.get(key)?.end();
    this.connections.delete(key);
  }
}

