import type { IPAddress } from '../../../core/types';
import type { PhonebookScope, VpnPhonebook, VpnPhonebookEntry } from '../vpnPhonebook';
import { ERROR_CANNOT_FIND_PHONEBOOK_ENTRY, ERROR_DNSNAME_NOT_RESOLVABLE, rasErrorText } from '../RasMessages';
import type { RasDialer, RasDialPhase } from './RasDialer';

export interface RasdialPort {
  readonly phonebook: VpnPhonebook;
  phonebookScopes(): readonly PhonebookScope[];
  resolveServer(name: string): Promise<IPAddress | null>;
  dialer(): RasDialer;
}

interface RasdialRequest {
  readonly entryName: string | null;
  readonly user: string;
  readonly password: string;
  readonly domain: string | null;
  readonly phone: string | null;
  readonly disconnect: boolean;
}

const COMPLETED = 'Command completed successfully.';
const EAP_MSCHAPV2_TYPE = /<Type(?:\s[^>]*)?>26<\/Type>/;
const UNIMPLEMENTED_SWITCHES = ['/callback:', '/phonebook:', '/prefixsuffix'];

function unimplemented(what: string): string {
  return `rasdial: this simulator does not implement ${what}`;
}

function rasError(code: number): string {
  return `Remote Access error ${code} - ${rasErrorText(code)}`;
}

function parse(args: readonly string[]): RasdialRequest | string {
  const positional: string[] = [];
  let domain: string | null = null;
  let phone: string | null = null;
  let disconnect = false;
  for (const arg of args) {
    const lower = arg.toLowerCase();
    if (lower === '/d' || lower === '/disconnect') { disconnect = true; continue; }
    if (lower.startsWith('/domain:')) { domain = arg.slice('/domain:'.length); continue; }
    if (lower.startsWith('/phone:')) { phone = arg.slice('/phone:'.length); continue; }
    const switchName = UNIMPLEMENTED_SWITCHES.find(name => lower.startsWith(name));
    if (switchName !== undefined) return unimplemented(switchName.replace(/:$/, ''));
    if (arg.startsWith('/')) return unimplemented(arg);
    positional.push(arg);
  }
  if (positional.length === 0 && !disconnect) return unimplemented('the status display of rasdial without parameters');
  if (positional[2] === '*') return unimplemented('the password prompt of *');
  return {
    entryName: positional[0] ?? null,
    user: positional[1] ?? '',
    password: positional[2] ?? '',
    domain, phone, disconnect,
  };
}

function find(port: RasdialPort, name: string): { scope: PhonebookScope; entry: VpnPhonebookEntry } | null {
  for (const scope of port.phonebookScopes()) {
    const entry = port.phonebook.find(scope, name);
    if (entry !== undefined) return { scope, entry };
  }
  return null;
}

function dialableRefusal(entry: VpnPhonebookEntry): string | null {
  if (entry.tunnelType !== 'Ikev2' && entry.tunnelType !== 'Automatic') {
    return unimplemented(`the ${entry.tunnelType} tunnel type`);
  }
  const mschap = entry.authenticationMethod.includes('MSChapv2');
  const eap = entry.authenticationMethod.includes('Eap')
    && (entry.eapConfigXml === '' || entry.eapConfigXml === null || EAP_MSCHAPV2_TYPE.test(entry.eapConfigXml));
  if (!mschap && !eap) return unimplemented(`the ${entry.authenticationMethod.join(', ')} authentication of an IKEv2 connection`);
  return null;
}

function hangUp(port: RasdialPort, entryName: string | null): string {
  const dialer = port.dialer();
  const names = entryName === null
    ? port.phonebookScopes().flatMap(scope => port.phonebook.entries(scope).map(entry => entry.name))
    : [find(port, entryName)?.entry.name ?? entryName];
  const connected = names.filter(name => dialer.isConnected(name));
  if (connected.length === 0) return unimplemented('/disconnect of a connection that is not established');
  for (const name of connected) dialer.hangUp(name);
  return COMPLETED;
}

function failureLines(name: string, phase: RasDialPhase, code: number): string[] {
  const lines = [`Connecting to ${name}...`];
  if (phase === 'verifying') lines.push('Verifying username and password...');
  lines.push(rasError(code));
  return lines;
}

export async function runRasdial(port: RasdialPort, args: readonly string[]): Promise<string> {
  const request = parse(args);
  if (typeof request === 'string') return request;
  if (request.disconnect) return hangUp(port, request.entryName);
  const found = find(port, request.entryName ?? '');
  if (found === null) return rasError(ERROR_CANNOT_FIND_PHONEBOOK_ENTRY);
  const { scope, entry } = found;
  const refusal = dialableRefusal(entry);
  if (refusal !== null) return refusal;
  const serverName = request.phone ?? entry.serverAddress;
  const server = await port.resolveServer(serverName);
  if (server === null) return failureLines(entry.name, 'connecting', ERROR_DNSNAME_NOT_RESOLVABLE).join('\n');
  const identity = request.domain === null || request.domain === '' ? request.user : `${request.domain}\\${request.user}`;
  const outcome = port.dialer().dial(entry, serverName, server, identity, request.password);
  if (outcome.ok === false) return failureLines(entry.name, outcome.phase, outcome.error).join('\n');
  port.phonebook.setConnectionStatus(scope, entry.name, 'Connected');
  return [
    `Connecting to ${entry.name}...`,
    'Verifying username and password...',
    'Registering your computer on the network...',
    `Successfully connected to ${entry.name}.`,
    COMPLETED,
  ].join('\n');
}
