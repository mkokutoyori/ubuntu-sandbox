import type { LinuxPam, PamTransactionOptions } from './LinuxPam';
import type { ResourceLimits } from '../limits/ResourceLimits';
import type { LinuxPamHost } from './PamLinuxHost';
import { PamFlag, PamReturn } from './PamReturnCode';
import { PamDialogue } from './PamDialogue';
import type { PamReply } from './PamHandle';
import { PamTransaction, runPamAsync, runPamSync, type PamConversation } from './PamTransaction';

export interface PamSessionSubject {
  readonly user: string;
  readonly ruser?: string;
  readonly rhost?: string;
  readonly tty?: string;
}

export class PamServiceSession {
  readonly transaction: PamTransaction<LinuxPamHost>;
  readonly user: string;
  private readonly loginMessages: string[] = [];
  maxTriesReached = false;
  sessionOpen = false;
  sessionMessages: string[] = [];
  accountMessages: string[] = [];

  get sessionUmask(): number {
    return this.transaction.handle.host.process.umask;
  }

  get sessionLimits(): ResourceLimits {
    return this.transaction.handle.host.process.limits;
  }

  constructor(pam: LinuxPam, service: string, options: PamTransactionOptions, subject: PamSessionSubject) {
    this.user = subject.user;
    this.transaction = pam.begin(service, options);
    this.transaction.handle.user = subject.user;
    if (subject.ruser !== undefined) this.transaction.handle.ruser = subject.ruser;
    if (subject.rhost !== undefined) this.transaction.handle.rhost = subject.rhost;
    if (subject.tty !== undefined) this.transaction.handle.tty = subject.tty;
  }

  private collect(text: string): void {
    if (text.length > 0) this.loginMessages.push(`${text}\n`);
  }

  conversation(answers: (prompt: string) => string | null): PamConversation {
    return (request) => request.map((message) => {
      if (message.style === 'prompt-echo-off') return { text: answers(message.text) };
      if (message.style === 'error' || message.style === 'info') {
        this.collect(message.text);
        return { text: '' };
      }
      return { text: null };
    });
  }

  authenticate(answers: (prompt: string) => string | null, permitEmptyPasswords: boolean): number {
    const flags = permitEmptyPasswords ? 0 : PamFlag.DISALLOW_NULL_AUTHTOK;
    const code = runPamSync(this.transaction.authenticate(flags), this.conversation(answers));
    if (code === PamReturn.MAXTRIES) this.maxTriesReached = true;
    return code;
  }

  async converse(
    ask: (prompt: string, echo: boolean) => Promise<string | null>, inform: (text: string) => Promise<void>, permitEmptyPasswords: boolean,
  ): Promise<number> {
    let gathered = '';
    const flags = permitEmptyPasswords ? 0 : PamFlag.DISALLOW_NULL_AUTHTOK;
    const code = await runPamAsync(this.transaction.authenticate(flags), async (request) => {
      const replies: PamReply[] = [];
      for (const { style, text } of request) {
        if (style === 'error' || style === 'info') {
          gathered += `${text}\n`;
          replies.push({ text: '' });
          continue;
        }
        const prompt = `${gathered}${text}`;
        gathered = '';
        replies.push({ text: await ask(prompt, style === 'prompt-echo-on') });
      }
      return replies;
    });
    if (code === PamReturn.MAXTRIES) this.maxTriesReached = true;
    if (code === PamReturn.SUCCESS) this.collect(gathered.replace(/\n$/, ''));
    else if (gathered !== '') await inform(gathered);
    return code;
  }

  account(): number {
    return runPamSync(this.transaction.acctMgmt(0), this.conversation(() => null));
  }

  takeLoginMessages(): string[] {
    return this.loginMessages.splice(0);
  }

  openSession(credentialFlags: number = PamFlag.ESTABLISH_CRED): void {
    const conversation = this.conversation(() => null);
    runPamSync(this.transaction.setcred(credentialFlags), conversation);
    this.takeLoginMessages();
    const code = runPamSync(this.transaction.openSession(0), conversation);
    this.sessionOpen = code === PamReturn.SUCCESS;
    this.sessionMessages = this.takeLoginMessages();
  }

  closeSession(): void {
    if (!this.sessionOpen) return;
    const conversation = this.conversation(() => null);
    runPamSync(this.transaction.closeSession(0), conversation);
    runPamSync(this.transaction.setcred(PamFlag.DELETE_CRED), conversation);
    this.takeLoginMessages();
    this.sessionOpen = false;
  }

  changeAuthtok(flags = 0): PamDialogue {
    return new PamDialogue(this.transaction.chauthtok(flags), () => this.end());
  }

  changeAuthtokWith(answers: (prompt: string) => string | null, flags = 0): number {
    return runPamSync(this.transaction.chauthtok(flags), this.conversation(answers));
  }

  end(): void {
    this.transaction.end();
  }
}
