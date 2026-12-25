import { padToWidth } from '@/network/devices/shells/cli/TextTable';
export type CryptoSessionMode = 'plain' | 'brief' | 'detail';

export interface SessionFlow {
  permit: string;
  activeSas: number;
  origin: string;
  decapsulated: number;
  decapsulationDrops: number;
  encapsulated: number;
  encapsulationDrops: number;
  remainingKilobytes: number;
  remainingSeconds: number;
}

export interface SessionIke {
  local: string;
  remote: string;
  active: boolean;
  connId: number;
  remainingSeconds: number;
  capabilities: string;
}

export interface CryptoSession {
  peer: string;
  port: number;
  interfaceName: string;
  phase1Id: string;
  uptimeSeconds: number | null;
  ike: SessionIke[];
  flows: SessionFlow[];
}

const INTERFACE_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ['GigabitEthernet', 'Gi'], ['FastEthernet', 'Fa'], ['TenGigabitEthernet', 'Te'], ['Ethernet', 'Et'],
  ['Serial', 'Se'], ['Tunnel', 'Tu'], ['Loopback', 'Lo'], ['Virtual-Access', 'Vi'],
];

export function shortCryptoInterfaceName(name: string): string {
  for (const [long, short] of INTERFACE_PREFIXES) if (name.startsWith(long)) return short + name.slice(long.length);
  return name;
}

export function sessionStatus(session: CryptoSession): string {
  const hasIke = session.ike.some((sa) => sa.active);
  const hasIpsec = session.flows.some((flow) => flow.activeSas > 0);
  if (hasIke) return hasIpsec ? 'UP-ACTIVE' : 'UP-IDLE';
  if (hasIpsec) return 'UP-NO-IKE';
  return session.ike.length > 0 ? 'DOWN-NEGOTIATING' : 'DOWN';
}

function statusCode(session: CryptoSession): string {
  const status = sessionStatus(session);
  if (status === 'UP-ACTIVE') return 'UA';
  if (status === 'UP-IDLE') return 'UI';
  if (status === 'UP-NO-IKE') return 'UK';
  if (status === 'DOWN-NEGOTIATING') return 'DN';
  return 'D';
}

export function formatClockDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

function brief(sessions: readonly CryptoSession[]): string {
  const lines = [
    'Status: A- Active, U - Up, D - Down, I - Idle, S - Standby, N - Negotiating',
    '        K - No IKE',
    'ivrf = (none)',
    `${padToWidth('Peer', 20)}${padToWidth('I/F', 13)}${padToWidth('Username', 17)}${padToWidth('Group/Phase1_id', 25)}${padToWidth('Uptime', 9)}Status`,
  ];
  for (const session of sessions) {
    lines.push(`${padToWidth(session.peer, 20)}${padToWidth(shortCryptoInterfaceName(session.interfaceName), 13)}${padToWidth('-', 17)}`
      + `${padToWidth(session.phase1Id, 25)}${padToWidth(session.uptimeSeconds === null ? '' : formatClockDuration(session.uptimeSeconds), 9)}${statusCode(session)}`);
  }
  return lines.join('\n');
}

function full(sessions: readonly CryptoSession[], detail: boolean): string {
  const lines = ['Crypto session current status', ''];
  if (detail) lines.push('Code: C - IKE Configuration mode, D - Dead Peer Detection', 'K - Keepalives, N - NAT-traversal, X - IKE Extended Authentication', '');
  sessions.forEach((session, index) => {
    if (index > 0) lines.push('');
    lines.push(`Interface: ${session.interfaceName}`);
    if (detail && session.uptimeSeconds !== null) lines.push(`Uptime: ${formatClockDuration(session.uptimeSeconds)}`);
    lines.push(`Session status: ${sessionStatus(session)}`);
    lines.push(detail
      ? `Peer: ${session.peer} port ${session.port} fvrf: (none) ivrf: (none)`
      : `Peer: ${session.peer} port ${session.port}`);
    if (detail) lines.push(`      Phase1_id: ${session.phase1Id}`, '      Desc: (none)');
    for (const ike of session.ike) {
      lines.push(`  IKE SA: local ${ike.local}/${session.port} remote ${ike.remote}/${session.port} ${ike.active ? 'Active' : 'Inactive'}`);
      if (detail) lines.push(`          Capabilities:${ike.capabilities} connid:${ike.connId} lifetime:${formatClockDuration(ike.remainingSeconds)}`);
    }
    for (const flow of session.flows) {
      lines.push(`  IPSEC FLOW: ${flow.permit}`);
      lines.push(`        Active SAs: ${flow.activeSas}, origin: ${flow.origin}`);
      if (detail) {
        lines.push(`        Inbound:  #pkts dec'ed ${flow.decapsulated} drop ${flow.decapsulationDrops} life (KB/Sec) ${flow.remainingKilobytes}/${flow.remainingSeconds}`);
        lines.push(`        Outbound: #pkts enc'ed ${flow.encapsulated} drop ${flow.encapsulationDrops} life (KB/Sec) ${flow.remainingKilobytes}/${flow.remainingSeconds}`);
      }
    }
  });
  return lines.join('\n');
}

export function renderCryptoSessions(sessions: readonly CryptoSession[], mode: CryptoSessionMode): string {
  if (sessions.length === 0) return mode === 'brief' ? brief([]) : '';
  if (mode === 'brief') return brief(sessions);
  return full(sessions, mode === 'detail');
}
