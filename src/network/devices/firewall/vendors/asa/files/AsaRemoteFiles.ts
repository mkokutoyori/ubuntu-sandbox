import { IPAddress } from '@/network/core/types';
import type { TftpEndpoint } from '@/network/tftp/types';
import { tftpGet, tftpSend } from '@/network/devices/shells/cisco/CiscoTftpCopy';
import { wireStringOfFileText } from '@/crypto/encoding';
import type { AsaFirewall } from '../AsaFirewall';
import { shownUrl, type RemoteFile } from './AsaFileUrl';
import { AsaScpTransfer, type FileOutcome, type PresentedKey } from './AsaScpTransfer';
import { smbExchange } from './AsaSmbTransfer';
import { AsaUrlTransfer } from './AsaUrlTransfer';

const UNKNOWN_HOST = 'Unknown host';

export class AsaRemoteFiles {
  private readonly scp: AsaScpTransfer;

  constructor(private readonly fw: AsaFirewall) { this.scp = new AsaScpTransfer(() => fw.runningState().sshStrictHostKeyCheck); }

  private async addressOf(file: RemoteFile): Promise<string | undefined> {
    return file.host.includes(':') ? file.host : (await this.fw.addressBehind(file.host))?.toString();
  }

  private portOf(file: RemoteFile): string | undefined { return file.nameif === undefined ? undefined : this.fw.portNamed(file.nameif); }

  private tcpOf(file: RemoteFile) {
    const port = this.portOf(file);
    return port === undefined ? this.fw.getTcpStack() : this.fw.getTcpStack().through(port);
  }

  private udpOf(file: RemoteFile): TftpEndpoint {
    const endpoint = this.fw.getUdpEndpoint();
    const iface = this.portOf(file);
    if (iface === undefined) return endpoint;
    return {
      allocateEphemeralPort: () => endpoint.allocateEphemeralPort(),
      udpBind: (port, handler, owner) => endpoint.udpBind(port, handler, owner),
      udpClose: (port) => endpoint.udpClose(port),
      sendUdpDatagramTo: (destination, destinationPort, sourcePort, payload) => this.fw.sendUdpDatagram({ destination: new IPAddress(String(destination)), destinationPort, sourcePort, payload, payloadBytes: payload.length, iface }),
    } as TftpEndpoint;
  }

  read(file: RemoteFile, password?: string): Promise<FileOutcome> { return this.exchange(file, password, undefined); }

  async write(file: RemoteFile, password: string | undefined, content: string): Promise<{ readonly bytes: number } | { readonly failure: string }> {
    const outcome = await this.exchange(file, password, content);
    return 'failure' in outcome ? outcome : { bytes: wireStringOfFileText(content).length };
  }

  async unknownKey(file: RemoteFile): Promise<(PresentedKey & { readonly address: string }) | null> {
    const address = await this.addressOf(file);
    if (address === undefined) return null;
    const key = await this.scp.unknownKey({ file, address, tcp: this.tcpOf(file) });
    return key === null ? null : { ...key, address };
  }

  async acceptKey(file: RemoteFile): Promise<void> {
    const address = await this.addressOf(file);
    if (address !== undefined) await this.scp.accept({ file, address, tcp: this.tcpOf(file) });
  }

  private async exchange(file: RemoteFile, password: string | undefined, body: string | undefined): Promise<FileOutcome> {
    const { fw } = this;
    const address = await this.addressOf(file);
    if (address === undefined) return { failure: UNKNOWN_HOST };
    if (file.scheme === 'tftp') return this.overTftp(file, address, body);
    if (file.scheme === 'scp') return this.scp.exchange({ file, address, tcp: this.tcpOf(file) }, password, body);
    if (file.scheme === 'smb') return smbExchange({ file, address, tcp: this.tcpOf(file), workstation: fw.getName() }, password, body);
    return new AsaUrlTransfer(fw, this.tcpOf(file)).exchange({
      url: shownUrl(file), body, ascii: file.ascii === true, activeMode: file.active === true || (file.scheme === 'ftp' && !fw.runningState().ftpPassive),
      ...(file.user === undefined ? {} : { credentials: { user: file.user, password: password ?? '' } }),
    });
  }

  private async overTftp(file: RemoteFile, address: string, body: string | undefined): Promise<FileOutcome> {
    const url = { host: file.host, file: file.path, address, port: file.port };
    if (body !== undefined) {
      const sent = await tftpSend(this.udpOf(file), url, body);
      return 'error' in sent ? { failure: reasonOf(sent.error) } : { content: '' };
    }
    const got = await tftpGet(this.udpOf(file), url);
    return 'erreur' in got ? { failure: reasonOf(got.erreur) } : { content: got.texte };
  }
}

function reasonOf(refusal: string): string { return /\(([^()]*(?:\([^()]*\))?[^()]*)\)$/.exec(refusal)?.[1] ?? refusal; }
