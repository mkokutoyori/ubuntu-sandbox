import { EmailService } from '../../../mgmt/EmailService';
import type { AsaFirewall } from '../AsaFirewall';
import { AsaUrlTransfer } from '../files/AsaUrlTransfer';

export class AsaLogDelivery {
  private readonly transfers: AsaUrlTransfer;
  private underway: Promise<void> = Promise.resolve();
  private delivering = false;

  constructor(private readonly fw: AsaFirewall) { this.transfers = new AsaUrlTransfer(fw); }

  private get settings() { return this.fw.getLoggingConfig().settings; }

  settled(): Promise<void> { return this.underway; }

  private next(run: () => Promise<void>): void { this.underway = this.underway.then(run); }

  private async quietly<T>(run: () => Promise<T>): Promise<T> {
    this.delivering = true;
    try { return await run(); } finally { this.delivering = false; }
  }

  mail(recipients: readonly string[], line: string): void {
    const { fromAddress } = this.settings;
    if (this.delivering || recipients.length === 0 || fromAddress === undefined) return;
    this.next(() => this.relay(recipients, fromAddress, line));
  }

  private async relay(recipients: readonly string[], sender: string, line: string): Promise<void> {
    const { fw } = this;
    for (const { nameif, host } of [...fw.runningState().smtpServers]) {
      const server = (await fw.addressBehind(host))?.toString();
      if (server === undefined || (nameif !== undefined && fw.egressInterfaceOf(server) !== fw.portNamed(nameif))) continue;
      const service = new EmailService({
        tcp: () => fw.getTcpStack(), hostname: () => fw.announcedName(), addressOf: () => Promise.resolve(server),
        settings: () => ({ server, security: 'none', replyTo: sender, validateServer: false }),
        localAddressToward: (address) => fw.localAddressToward(address), tls: () => ({ verifier: fw.pki().peerVerifier().verifier }),
      });
      if (await this.quietly(() => service.send({ recipients, sender, subject: line, body: '' }))) return;
    }
  }

  upload(name: string, text: string): void {
    const { ftpServer } = this.settings;
    if (ftpServer === undefined) return;
    this.next(async () => {
      const { host, path, user, password } = ftpServer;
      const address = (await this.fw.addressBehind(host))?.toString();
      if (address === undefined) return;
      const folder = path.replace(/^\/+|\/+$/g, '');
      const url = `ftp://${address}/${folder === '' ? '' : `${folder}/`}${name}`;
      await this.quietly(() => this.transfers.exchange({ url, credentials: { user, password }, activeMode: !this.fw.runningState().ftpPassive, body: text }));
    });
  }
}
