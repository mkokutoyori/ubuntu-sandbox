import type { IEventBus } from '@/events/EventBus';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { SmtpServer } from '@/network/smtp/SmtpServer';
import { selfSignedSmtpCert, type TlsServerConfig } from '@/network/smtp/starttls';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { inetEndpointOf, parseMasterCf, type MasterService } from './MasterCf';
import { POSTFIX_DIALECT } from './PostfixDialect';
import type { PostfixParameters } from './PostfixConfig';
import { POSTFIX_MASTER_CF } from './PostfixMasterFile';
import { POSTFIX_PROCESS_LIMIT, type PostfixService } from './PostfixService';

export interface PostfixMachine {
  readonly bus: IEventBus;
  hostname(): string;
  tcp(): TcpStack;
  readFile(path: string): string | null;
  servicePort(name: string): number | null;
  masterPid(): number | undefined;
}

interface SmtpListener {
  readonly server: SmtpServer;
  readonly addresses: readonly string[];
  readonly processLimit: number;
}

const ANY = { ipv4: '0.0.0.0', ipv6: '::' } as const;
const LOOPBACK = { ipv4: '127.0.0.1', ipv6: '::1' } as const;
const isTrue = (value: string): boolean => /^(yes|true)$/i.test(value);

export class PostfixMailSystem {
  private listeners: readonly SmtpListener[] = [];
  private certificate: TlsServerConfig | null = null;

  constructor(private readonly machine: PostfixMachine, readonly service: PostfixService) {}

  start(): void {
    this.closeListeners();
    this.listeners = parseMasterCf(this.machine.readFile(POSTFIX_MASTER_CF) ?? '').flatMap((service) => this.listenerFor(service));
    const pid = this.machine.masterPid();
    const identity: ListenerIdentity | undefined = pid === undefined ? undefined : { pid, processName: 'master' };
    for (const { server, addresses, processLimit } of this.listeners) server.start(identity, processLimit, addresses);
    this.service.start();
  }

  stop(): void {
    this.closeListeners();
    this.service.stop();
  }

  private closeListeners(): void {
    for (const { server } of this.listeners) server.stop();
    this.listeners = [];
  }

  private listenerFor(service: MasterService): SmtpListener[] {
    if (service.type !== 'inet' || service.program !== 'smtpd') return [];
    const { host, service: portName } = inetEndpointOf(service.name);
    const port = /^\d+$/.test(portName) ? Number(portName) : this.machine.servicePort(portName);
    if (port === null) return [];
    const parameters = this.service.parameters(service.overrides);
    const implicitTls = isTrue(parameters.value('smtpd_tls_wrappermode'));
    const tlsLevel = parameters.value('smtpd_tls_security_level');
    const server = new SmtpServer(this.machine.tcp(), {
      hostname: parameters.value('myhostname'), eventBus: this.machine.bus, policy: this.service.policyOf(service.overrides),
      syslogName: parameters.value('syslog_name'), submissionMode: false,
      dialect: POSTFIX_DIALECT, tlsSupported: tlsLevel !== '' && tlsLevel !== 'none', tlsRequired: tlsLevel === 'encrypt',
      heloRequired: isTrue(parameters.value('smtpd_helo_required')), verifyEnabled: !isTrue(parameters.value('disable_vrfy_command')),
      maxMessageSize: Number(parameters.value('message_size_limit')) || undefined, authEnabled: isTrue(parameters.value('smtpd_sasl_auth_enable')),
    }, port, { tls: () => this.tls(), implicitTls });
    return [{ server, addresses: this.addressesOf(host, parameters), processLimit: service.processLimit ?? POSTFIX_PROCESS_LIMIT }];
  }

  private addressesOf(host: string | null, parameters: PostfixParameters): string[] {
    const protocols = parameters.list('inet_protocols');
    const families = (['ipv4', 'ipv6'] as const).filter((family) => protocols.includes('all') || protocols.includes(family));
    const wanted = host === null ? parameters.list('inet_interfaces') : [host];
    return [...new Set(wanted.flatMap((name): string[] => {
      if (name === 'all') return families.map((family) => ANY[family]);
      if (name === 'loopback-only' || name === 'localhost') return families.map((family) => LOOPBACK[family]);
      if (IPAddress.tryParse(name) !== null) return families.includes('ipv4') ? [name] : [];
      const v6 = IPv6Address.tryParse(name.replace(/^\[|\]$/g, ''));
      return v6 !== null && families.includes('ipv6') ? [v6.toString()] : [];
    }))];
  }

  private tls(): TlsServerConfig {
    if (this.certificate === null) {
      const { cert, keyPair } = selfSignedSmtpCert(`CN=${this.machine.hostname()}`);
      this.certificate = { serverCert: cert, serverPrivateKey: keyPair.privateKey };
    }
    return this.certificate;
  }
}
