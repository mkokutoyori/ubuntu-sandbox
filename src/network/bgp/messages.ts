/**
 * BGP-4 protocol messages (RFC 4271 §4).
 *
 * These are the four message types a BGP speaker exchanges over an
 * established TCP/179 connection. They are modelled as structured
 * payloads carried on the router's real TCP byte stream — the simulator
 * ships the struct as the TCP segment payload, exactly as EIGRP ships its
 * packet structs inside IPv4 protocol-88 frames (see `eigrp/packets.ts`).
 * No hand-rolled octet (de)serialisation: the transport is the simulated
 * TcpStack, the cable carries the segment, the peer re-enters its stack.
 *
 * SRP: data shapes and protocol constants only — no FSM/engine behaviour.
 */
import type { BgpOrigin } from './bestPath';

/** Well-known TCP port for BGP (RFC 4271 §4.1). */
export const BGP_PORT = 179;
/** Current BGP version carried in OPEN (RFC 4271 §4.2). */
export const BGP_VERSION = 4;
/** Default Hold Time advertised in OPEN, seconds (RFC 4271 §4.2 / §10). */
export const BGP_DEFAULT_HOLD_SEC = 90;
/** Default KEEPALIVE interval — Hold Time / 3 (RFC 4271 §4.4). */
export const BGP_DEFAULT_KEEPALIVE_SEC = 30;
/**
 * Default ConnectRetryTime, seconds (RFC 4271 §8.2.2 / §10). It is the
 * FSM's own retry clock: while it runs, a peer whose transport
 * connection failed sits in Active and is NOT re-dialled. Nothing else
 * paces those attempts — which is why dialling from anywhere but this
 * timer turns an unreachable neighbour into a flood.
 */
export const BGP_DEFAULT_CONNECT_RETRY_SEC = 120;

export type BgpMessageType = 'open' | 'update' | 'keepalive' | 'notification' | 'route-refresh';

/**
 * OPEN (RFC 4271 §4.2) — the first message after the TCP connection is
 * up; it negotiates version, the peer's AS, the Hold Time and the BGP
 * Identifier (router-id).
 */
export interface BgpOpenMessage {
  readonly type: 'bgp';
  readonly message: 'open';
  readonly version: number;
  readonly asn: number;
  readonly holdTimeSec: number;
  /** BGP Identifier (router-id), dotted quad (RFC 4271 §4.2). */
  readonly bgpIdentifier: string;
  readonly capabilities?: BgpCapabilities;
}

export const AFI_IPV4 = 1;
export const AFI_IPV6 = 2;
export const SAFI_UNICAST = 1;
export const SAFI_MPLS_VPN = 128;
export const AFI_L2VPN = 25;
export const SAFI_VPLS = 65;
export const SAFI_EVPN = 70;

export interface BgpAddressFamily {
  readonly afi: number;
  readonly safi: number;
}

export interface BgpCapabilities {
  readonly multiprotocol: readonly BgpAddressFamily[];
  readonly gracefulRestartSec?: number;
  readonly routeRefresh?: boolean;
}

export interface BgpRouteRefreshMessage extends BgpAddressFamily {
  readonly type: 'bgp';
  readonly message: 'route-refresh';
}

export interface BgpAggregator {
  readonly asn: number;
  readonly routerId: string;
}

export interface BgpVpnv4Nlri {
  readonly rd: string;
  readonly network: string;
  readonly prefixLength: number;
  readonly label: number;
}

export interface BgpVpnv4Withdrawal {
  readonly rd: string;
  readonly network: string;
  readonly prefixLength: number;
}

export interface BgpReflectionTrace {
  readonly confederationPath?: readonly number[];
  readonly originatorId?: string;
  readonly clusterList?: readonly string[];
}

export interface BgpVpnv4Attributes extends BgpReflectionTrace {
  readonly origin: BgpOrigin;
  readonly asPath: readonly number[];
  readonly localPref?: number;
  readonly med?: number;
  readonly extendedCommunities: readonly string[];
}

export interface BgpVplsNlri {
  readonly rd: string;
  readonly veId: number;
  readonly veBlockOffset: number;
  readonly veBlockSize: number;
  readonly labelBase: number;
}

export interface BgpLayer2Info {
  readonly encapsulationType: number;
  readonly controlWord: boolean;
  readonly sequenced: boolean;
  readonly mtu: number;
}

export interface BgpVplsReach {
  readonly nextHop: string;
  readonly nlri: readonly BgpVplsNlri[];
  readonly attributes: {
    readonly origin: BgpOrigin;
    readonly asPath: readonly number[];
    readonly localPref?: number;
    readonly routeTargets: readonly string[];
    readonly layer2Info: BgpLayer2Info;
  };
}

export interface BgpVplsUnreach {
  readonly nlri: readonly BgpVplsNlri[];
}

export type BgpEvpnRoute =
  | {
    readonly routeType: 2; readonly rd: string; readonly esi: string; readonly ethernetTag: number;
    readonly mac: string; readonly ip?: string; readonly labels: readonly number[];
  }
  | { readonly routeType: 3; readonly rd: string; readonly ethernetTag: number; readonly originatorIp: string }
  | {
    readonly routeType: 5; readonly rd: string; readonly esi: string; readonly ethernetTag: number;
    readonly network: string; readonly prefixLength: number; readonly gatewayIp: string; readonly label: number;
  };

export interface BgpEvpnReach {
  readonly nextHop: string;
  readonly routes: readonly BgpEvpnRoute[];
  readonly attributes: {
    readonly origin: BgpOrigin;
    readonly asPath: readonly number[];
    readonly localPref?: number;
    readonly routeTargets: readonly string[];
    readonly routerMac?: string;
    readonly macMobilitySequence?: number;
  } & BgpReflectionTrace;
}

export interface BgpEvpnUnreach {
  readonly routes: readonly BgpEvpnRoute[];
}

export interface BgpMpReach {
  readonly afi: number;
  readonly safi: number;
  readonly nextHop: string;
  readonly nlri: readonly BgpVpnv4Nlri[];
  readonly attributes: BgpVpnv4Attributes;
}

export interface BgpMpUnreach {
  readonly afi: number;
  readonly safi: number;
  readonly nlri: readonly BgpVpnv4Withdrawal[];
}

export interface BgpIpv6Reach {
  readonly linkLocalNextHop?: string;
  readonly nlri: readonly BgpNlri[];
  readonly attributes: BgpPathAttributes;
}

/** A single NLRI prefix, announced or withdrawn (RFC 4271 §4.3). */
export interface BgpNlri {
  readonly network: string;
  readonly prefixLength: number;
}

/**
 * Path attributes carried with announced NLRI (RFC 4271 §5.1). LOCAL_PREF
 * is only meaningful inside an AS (§5.1.5) and MED only between paths from
 * the same neighbouring AS (§5.1.4); both are optional on the wire.
 */
export interface BgpPathAttributes extends BgpReflectionTrace {
  readonly origin: BgpOrigin;            // §5.1.1 ORIGIN
  readonly asPath: readonly number[];    // §5.1.2 AS_PATH
  readonly nextHop: string;              // §5.1.3 NEXT_HOP
  readonly med?: number;                 // §5.1.4 MULTI_EXIT_DISC
  readonly localPref?: number;           // §5.1.5 LOCAL_PREF (iBGP)
  readonly communities?: readonly string[];
  readonly asSet?: readonly number[];
  readonly atomicAggregate?: true;
  readonly aggregator?: BgpAggregator;
}

/**
 * UPDATE (RFC 4271 §4.3) — advertises feasible routes (NLRI + a single
 * set of path attributes) and/or withdraws routes that are no longer
 * feasible. Attributes are present iff at least one prefix is announced.
 */
export interface BgpUpdateMessage {
  readonly type: 'bgp';
  readonly message: 'update';
  readonly withdrawn: readonly BgpNlri[];
  readonly announced: readonly BgpNlri[];
  readonly attributes?: BgpPathAttributes;
  readonly mpReach?: BgpMpReach;
  readonly mpUnreach?: BgpMpUnreach;
  readonly vplsReach?: BgpVplsReach;
  readonly vplsUnreach?: BgpVplsUnreach;
  readonly evpnReach?: BgpEvpnReach;
  readonly evpnUnreach?: BgpEvpnUnreach;
  readonly ipv6Reach?: BgpIpv6Reach;
  readonly ipv6Unreach?: { readonly nlri: readonly BgpNlri[] };
}

/** KEEPALIVE (RFC 4271 §4.4) — header only; resets the peer's Hold Timer. */
export interface BgpKeepaliveMessage {
  readonly type: 'bgp';
  readonly message: 'keepalive';
}

/**
 * NOTIFICATION (RFC 4271 §4.5) — sent on any error; the sender closes the
 * connection immediately afterwards.
 */
export interface BgpNotificationMessage {
  readonly type: 'bgp';
  readonly message: 'notification';
  readonly errorCode: number;
  readonly errorSubcode: number;
  readonly data?: string;
}

export interface BgpErrorCode {
  readonly code: number;
  readonly subcode: number;
}

export const NO_BGP_ERROR: BgpErrorCode = Object.freeze({ code: 0, subcode: 0 });

export function errorCodeOf(notification: BgpNotificationMessage): BgpErrorCode {
  return Object.freeze({ code: notification.errorCode, subcode: notification.errorSubcode });
}

export type BgpMessage =
  | BgpOpenMessage
  | BgpUpdateMessage
  | BgpKeepaliveMessage
  | BgpRouteRefreshMessage
  | BgpNotificationMessage;

/** NOTIFICATION Error Codes (RFC 4271 §4.5 / §6). */
export const BGP_ERROR = {
  MESSAGE_HEADER: 1,
  OPEN_MESSAGE: 2,
  UPDATE_MESSAGE: 3,
  HOLD_TIMER_EXPIRED: 4,
  FSM_ERROR: 5,
  CEASE: 6,
} as const;

export const CEASE_SUBCODE = {
  MAXIMUM_PREFIXES_REACHED: 1,
  ADMINISTRATIVE_SHUTDOWN: 2,
  PEER_DECONFIGURED: 3,
  ADMINISTRATIVE_RESET: 4,
  OTHER_CONFIGURATION_CHANGE: 6,
  CONNECTION_COLLISION_RESOLUTION: 7,
} as const;

/** Message Header Error subcodes (RFC 4271 §6.1). */
export const BGP_HEADER_ERROR = {
  CONNECTION_NOT_SYNCHRONIZED: 1,
  BAD_MESSAGE_LENGTH: 2,
  BAD_MESSAGE_TYPE: 3,
} as const;

/** UPDATE Message Error subcodes (RFC 4271 §6.3). */
export const BGP_UPDATE_ERROR = {
  MALFORMED_ATTRIBUTE_LIST: 1,
  ATTRIBUTE_LENGTH_ERROR: 5,
  OPTIONAL_ATTRIBUTE_ERROR: 9,
  INVALID_NETWORK_FIELD: 10,
  MALFORMED_AS_PATH: 11,
} as const;

/** OPEN Message Error subcodes (RFC 4271 §6.2). */
export const BGP_OPEN_ERROR = {
  UNSUPPORTED_VERSION: 1,
  BAD_PEER_AS: 2,
  BAD_BGP_IDENTIFIER: 3,
  UNSUPPORTED_OPTIONAL_PARAM: 4,
  UNACCEPTABLE_HOLD_TIME: 6,
} as const;

/** Structural guard for a payload arriving on the BGP TCP stream. */
export function isBgpMessage(p: unknown): p is BgpMessage {
  if (!p || typeof p !== 'object') return false;
  const c = p as { type?: unknown; message?: unknown };
  if (c.type !== 'bgp') return false;
  return c.message === 'open' || c.message === 'update'
    || c.message === 'keepalive' || c.message === 'notification' || c.message === 'route-refresh';
}

/** Build a KEEPALIVE (the only message with no parameters). */
export function keepalive(): BgpKeepaliveMessage {
  return { type: 'bgp', message: 'keepalive' };
}
