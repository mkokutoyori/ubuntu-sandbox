import type { DomainEvent } from '@/events/types';
import { peerAddress } from '@/network/ipsec/IPSecEngine';
import type { FirewallLogDraft, FirewallLogLevel } from '../logging/FirewallLogStore';
import type { ModeCfgAssignment, Phase1Tunnel } from './IpsecTunnelTable';

export interface VpnEventOwner {
  readonly tunnel: Phase1Tunnel;
  readonly vdom: string;
  readonly assignment?: ModeCfgAssignment;
}

export interface VpnEventLogPorts {
  now(): number;
  childrenOf(peer: string): number;
  ownerOf(peer: string): VpnEventOwner | undefined;
  addressOf(iface: string): string | undefined;
  append(vdom: string, draft: FirewallLogDraft): void;
}

interface VpnMessage {
  readonly id: string;
  readonly level: FirewallLogLevel;
  readonly logdesc: string;
  readonly msg: string;
  readonly action: string;
}

const MESSAGES = {
  phaseOneError: { id: '0101037124', level: 'error', logdesc: 'IPsec phase 1 error', msg: 'IPsec phase 1 error', action: 'negotiate' },
  phaseTwoError: { id: '0101037125', level: 'error', logdesc: 'IPsec phase 2 error', msg: 'IPsec phase 2 error', action: 'negotiate' },
  phaseOne: { id: '0101037127', level: 'notice', logdesc: 'Progress IPsec phase 1', msg: 'progress IPsec phase 1', action: 'negotiate' },
  phaseTwo: { id: '0101037129', level: 'notice', logdesc: 'Progress IPsec phase 2', msg: 'progress IPsec phase 2', action: 'negotiate' },
  installed: { id: '0101037133', level: 'notice', logdesc: 'IPsec SA installed', msg: 'install IPsec SA', action: 'install_sa' },
  phaseOneDeleted: { id: '0101037134', level: 'notice', logdesc: 'IPsec phase 1 SA deleted', msg: 'delete IPsec phase 1 SA', action: 'delete_phase1_sa' },
  phaseTwoDeleted: { id: '0101037135', level: 'notice', logdesc: 'IPsec phase 2 SA deleted', msg: 'delete IPsec phase 2 SA', action: 'delete_ipsec_sa' },
  deadPeer: { id: '0101037136', level: 'error', logdesc: 'IPsec DPD failed', msg: 'IPsec DPD failure', action: 'dpd' },
  connection: { id: '0101037138', level: 'notice', logdesc: 'IPsec connection status changed', msg: 'IPsec connection status change', action: '' },
  selectors: { id: '0101037139', level: 'notice', logdesc: 'IPsec phase 2 status changed', msg: 'IPsec phase 2 status change', action: '' },
} as const satisfies Record<string, VpnMessage>;

const FINAL_MAIN_MODE_STAGE = 3;

type Fields = Record<string, string | number | undefined>;

interface PhaseOneFacts {
  readonly cookies: string;
  readonly initiator: boolean;
  readonly natTraversal: boolean;
  readonly version: 1 | 2;
}

const NO_COOKIE = '0'.repeat(16);

const cookieText = (spi: string | undefined): string => (spi ?? '').replace(/^0x/, '').toLowerCase().padStart(16, '0');

const hexSpi = (spi: number): string => (spi >>> 0).toString(16).padStart(8, '0');

function negotiationErrorOf(reason: string): string {
  if (/PSK mismatch|AUTHENTICATION_FAILED/.test(reason)) return 'probable preshared key mismatch';
  if (/No matching transform|NO_PROPOSAL|No matching (ISAKMP|IKE)|PFS mismatch|TS_UNACCEPTABLE/i.test(reason)) return 'peer SA proposal not match local policy';
  return reason;
}

export class VpnEventLog {
  private readonly facts = new Map<string, PhaseOneFacts>();
  private readonly upSince = new Map<string, number>();
  private readonly assignments = new Map<string, ModeCfgAssignment>();

  constructor(private readonly ports: VpnEventLogPorts) {}

  observe(event: DomainEvent): void {
    switch (event.topic) {
      case 'ipsec.ike.sa-installed': return this.phaseOneUp(event.payload);
      case 'ipsec.ike.sa-deleted':
        if (this.facts.has(event.payload.peerIp)) this.write(event.payload.peerIp, MESSAGES.phaseOneDeleted);
        return;
      case 'ipsec.sa.installed':
        return this.phaseTwoUp(event.payload.peerIp, event.payload.spiInbound, event.payload.spiOutbound);
      case 'ipsec.sa.deleted': return this.phaseTwoDown(event.payload);
      case 'ipsec.dpd.peer-down':
        this.write(event.payload.peerIp, MESSAGES.deadPeer, { status: 'dpd_failure' });
        return;
      case 'ipsec.negotiation.failed': {
        const { peerIp, phase, reason, spiInitiator, spiResponder, eapUser } = event.payload;
        this.write(peerIp, phase === 1 ? MESSAGES.phaseOneError : MESSAGES.phaseTwoError, {
          status: 'negotiate_error', reason: negotiationErrorOf(reason), eapuser: eapUser,
          ...(spiInitiator === undefined ? {} : { cookies: `${cookieText(spiInitiator)}/${cookieText(spiResponder)}` }),
        });
      }
    }
  }

  private phaseOneUp(payload: Extract<DomainEvent, { topic: 'ipsec.ike.sa-installed' }>['payload']): void {
    const { peerIp: peer, spiInitiator, spiResponder, weInitiated, natTraversal, version } = payload;
    this.facts.set(peer, {
      cookies: `${cookieText(spiInitiator)}/${cookieText(spiResponder)}`,
      initiator: weInitiated === true, natTraversal: natTraversal === true, version,
    });
    this.write(peer, MESSAGES.phaseOne, this.progress(peer, FINAL_MAIN_MODE_STAGE, 'AUTH'));
  }

  private phaseTwoUp(peer: string, inbound: number, outbound: number): void {
    const role = this.roleOf(peer);
    this.write(peer, MESSAGES.phaseTwo, this.progress(peer, undefined, 'CREATE_CHILD'));
    this.write(peer, MESSAGES.installed, { role, in_spi: hexSpi(inbound), out_spi: hexSpi(outbound) });
    this.write(peer, MESSAGES.selectors, {}, 'phase2-up');
    if (this.upSince.has(peer)) return;
    this.upSince.set(peer, this.ports.now());
    this.write(peer, MESSAGES.connection, { ...this.connectionFields(0), duration: 0, sentbyte: 0, rcvdbyte: 0, nextstat: 0 }, 'tunnel-up');
  }

  private phaseTwoDown(payload: Extract<DomainEvent, { topic: 'ipsec.sa.deleted' }>['payload']): void {
    const { peerIp: peer, spiInbound, spiOutbound, bytesSent, bytesReceived, reason } = payload;
    this.write(peer, MESSAGES.phaseTwoDeleted, {
      in_spi: hexSpi(spiInbound), out_spi: spiOutbound === undefined ? undefined : hexSpi(spiOutbound),
    });
    if (reason === 'replaced') return;
    this.write(peer, MESSAGES.selectors, {}, 'phase2-down');
    const since = this.upSince.get(peer);
    if (since === undefined || this.ports.childrenOf(peer) > 0) return;
    this.upSince.delete(peer);
    this.write(peer, MESSAGES.connection, {
      ...this.connectionFields(since), sentbyte: bytesSent ?? 0, rcvdbyte: bytesReceived ?? 0, nextstat: 0,
    }, 'tunnel-down');
    this.assignments.delete(peer);
  }

  private connectionFields(since: number): Fields {
    return { tunnelip: 'N/A', tunneltype: 'ipsec', duration: Math.max(0, Math.floor((this.ports.now() - since) / 1000)) };
  }

  private roleOf(peer: string): 'initiator' | 'responder' {
    return this.facts.get(peer)?.initiator ? 'initiator' : 'responder';
  }

  private progress(peer: string, stage: number | undefined, exchange: string): Fields {
    const facts = this.facts.get(peer);
    const initiator = facts?.initiator === true;
    return {
      status: 'success', init: initiator ? 'local' : 'remote',
      ...(facts?.version === 2 ? { exch: exchange } : { mode: stage === undefined ? 'quick' : this.ports.ownerOf(peer)?.tunnel.exchangeMode ?? 'main' }),
      dir: initiator ? 'outbound' : 'inbound', stage: facts?.version === 2 ? undefined : stage,
      role: this.roleOf(peer), result: 'DONE', version: facts?.version === 2 ? 'IKEv2' : 'IKEv1',
    };
  }

  private write(peer: string, message: VpnMessage, fields: Fields = {}, action = message.action): void {
    const owner = this.ports.ownerOf(peer);
    if (owner === undefined) return;
    const { tunnel, vdom } = owner;
    if (owner.assignment !== undefined) this.assignments.set(peer, owner.assignment);
    const assignment = owner.assignment ?? this.assignments.get(peer);
    const facts = this.facts.get(peer);
    const port = facts?.natTraversal ? 4500 : 500;
    this.ports.append(vdom, {
      at: this.ports.now(), type: 'event', subtype: 'vpn', level: message.level, id: message.id,
      fields: {
        logdesc: message.logdesc, msg: message.msg, action,
        remip: peerAddress(peer), locip: this.ports.addressOf(tunnel.boundInterface), remport: port, locport: port,
        outintf: tunnel.boundInterface, cookies: facts?.cookies ?? `${NO_COOKIE}/${NO_COOKIE}`,
        user: assignment?.user ?? 'N/A', group: 'N/A', xauthuser: 'N/A', xauthgroup: 'N/A',
        assignip: assignment?.address ?? 'N/A', vpntunnel: tunnel.name, ...fields,
      },
    });
  }
}
