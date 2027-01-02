/**
 * ReplicationSession — multi-DC AD replication (PRD-Windows-Server-
 * Advanced.md §5 P4, inspired by MS-DRSR — a Microsoft-proprietary RPC
 * spec this simulator doesn't reproduce byte-for-byte, so the wire
 * payload is a JSON PDU over a real TCP connection to the port the partner's
 * endpoint mapper returns for the drsuapi interface, the same
 * convention `SmbServerHandler`/`WinRmServerHandler` use for their own
 * JSON-over-TCP protocols, rather than a byte-exact DRSUAPI encoding).
 *
 * Pull model: a DC dials a partner, sends its own high-watermark vector,
 * and the partner returns every entry it hasn't seen yet — a "cycle of
 * replication", triggered manually or on an interval by the caller (no
 * KCC/automatic topology computation modeled, per PRD §2.2 scope).
 */
import type { TcpStack, TcpSocket } from '@/network/tcp/TcpStack';
import type { DirectoryStore } from '../DirectoryStore';
import { decodeRidPool, encodeRidPool, type RidPool, type RidPoolRequest } from '../RidAllocator';
import type { EntryReplMeta } from '../ldap/DirectoryTree';
import { formatDN } from '../ldap/LdapDN';
import {
  type HighWatermarkVectorWire, encodeHighWatermarkVector, decodeHighWatermarkVector,
} from './HighWatermarkVector';
import { type IEventBus } from '@/events/EventBus';
import { detachedBus } from '@/events/BusHolder';
import { mapEndpoint, type EndpointLookup } from '@/network/dcerpc/EndpointMapper';
import type { RpcSyntaxId } from '@/network/dcerpc/RpcPdu';
import { WIN32_MESSAGES } from '../../../Win32Messages';

export const DIRECTORY_REPLICATION_INTERFACE: RpcSyntaxId = { uuid: 'e3514235-4b06-11d1-ab04-00c04fc2dcd2', major: 4, minor: 0 };

const RPC_S_SERVER_UNAVAILABLE = 1722;
const RPC_S_CALL_FAILED = 1726;
const EPT_S_NOT_REGISTERED = 1753;
const ERROR_DS_DRA_SOURCE_DISABLED = 8456;
const ERROR_DS_DRA_SINK_DISABLED = 8457;

export const NETWORK_REPLICATION_STATUSES: readonly number[] = [RPC_S_SERVER_UNAVAILABLE, RPC_S_CALL_FAILED, EPT_S_NOT_REGISTERED];

const STATUS_OF_LOOKUP: Readonly<Record<Exclude<EndpointLookup['outcome'], 'mapped'>, number>> = {
  unavailable: RPC_S_SERVER_UNAVAILABLE,
  'not-registered': EPT_S_NOT_REGISTERED,
  'call-failed': RPC_S_CALL_FAILED,
};

export interface ReplicationFailure { readonly ok: false; readonly error: string; readonly status: number }

function replicationFailure(status: number): ReplicationFailure {
  return { ok: false, status, error: WIN32_MESSAGES.get(status) ?? '' };
}

interface ReplicationPullRequest {
  kind: 'pullRequest';
  requesterVector: HighWatermarkVectorWire;
}
interface ReplicatedObject {
  dn: string;
  attributes: Record<string, string[]>;
  stamp: EntryReplMeta;
}
interface ReplicationPullResponse {
  kind: 'pullResponse';
  responderInvocationId: string;
  changes: ReplicatedObject[];
  /** PRD-Repadmin.md P8: set when the responder has `DISABLE_OUTBOUND_REPL` posed — `changes` is always empty alongside this. */
  status?: number;
}
/** `repadmin /syncall ... /P` (push mode): the source DC notifies a partner to pull from it right now, instead of waiting for that partner's own schedule. */
interface ReplicationSyncNotify {
  kind: 'syncNotify';
}
interface ReplicationSyncNotifyAck {
  kind: 'syncNotifyAck';
  ok: boolean;
}
/** PRD-Repadmin.md P1: a remote `repadmin` dial asking a DC for its own replication status, so `/showrepl`/`/showconn`/`/showvector`/etc. run against a named DC report THAT DC's real state rather than the caller's. */
interface ReplicationStatusRequest {
  kind: 'statusRequest';
  /** PRD-Repadmin.md P6: `/showobjmeta <DC> <ObjectDN>` against a remote DC reuses this same PDU rather than adding a second one (§3 — "un seul point d'extension de protocole"). */
  objectDn?: string;
}
interface ReplicationStatusResponse {
  kind: 'statusResponse';
  fqdn: string;
  invocationId: string;
  log: ReplicationLogEntry[];
  outboundVector: HighWatermarkVectorWire;
  /** Set when the request carried `objectDn`: the object's replication stamp, or `null` if no such object exists on this DC. */
  objectMeta?: EntryReplMeta | null;
  options?: string[];
  namingContexts?: string[];
}
/** PRD-Repadmin.md P8: `repadmin /options <DC> +|-OPTION` where `<DC>` is a remote DC — sets the option directly on that DC's own `ntdsOptions`. */
interface ReplicationSetOptionRequest {
  kind: 'setOptionRequest';
  option: string;
  enabled: boolean;
}
interface ReplicationSetOptionAck {
  kind: 'setOptionAck';
  ok: boolean;
}
/** PRD-Repadmin.md P3: `repadmin /replicate <DestDC> <SourceDC> <NC>` where `<DestDC>` is a remote DC — tells it to pull from `sourceIp` right now (distinct from `syncNotify`, which always means "pull from whoever is notifying you"). */
interface ReplicationTriggerPull {
  kind: 'triggerPull';
  sourceIp: string;
}
interface ReplicationTriggerPullAck {
  kind: 'triggerPullAck';
  ok: boolean;
  applied: number;
  error?: string;
  status?: number;
}
interface RidAllocationRequest {
  kind: 'ridAllocationRequest';
  controller: string;
  currentPool: string | null;
}
interface RidAllocationResponse {
  kind: 'ridAllocationResponse';
  pool: string | null;
}
type ReplicationRequest =
  | ReplicationPullRequest | ReplicationSyncNotify | ReplicationStatusRequest | ReplicationTriggerPull | ReplicationSetOptionRequest
  | RidAllocationRequest;

type ReplicationExchange<T> = { readonly reply: T; readonly failure: null } | { readonly reply: null; readonly failure: ReplicationFailure };

function unanswered(status: number): { readonly reply: null; readonly failure: ReplicationFailure } {
  return { reply: null, failure: replicationFailure(status) };
}

function exchange<T extends { kind: string }>(tcpStack: TcpStack, address: string, request: ReplicationRequest, expected: T['kind']): ReplicationExchange<T> {
  const endpoint = mapEndpoint(tcpStack, address, DIRECTORY_REPLICATION_INTERFACE);
  if (endpoint.outcome !== 'mapped') return unanswered(STATUS_OF_LOOKUP[endpoint.outcome]);
  const socket = tcpStack.connectNow(address, endpoint.port.value);
  if (!socket) return unanswered(RPC_S_SERVER_UNAVAILABLE);
  const received: T[] = [];
  const unsubscribe = socket.onData((data) => {
    if (!(data instanceof Uint8Array)) return;
    try { received.push(JSON.parse(new TextDecoder().decode(data)) as T); } catch { return; }
  });
  socket.send(new TextEncoder().encode(JSON.stringify(request)));
  unsubscribe();
  socket.close();
  const reply = received.find((message) => message.kind === expected);
  return reply === undefined ? unanswered(RPC_S_CALL_FAILED) : { reply, failure: null };
}

export function requestRidPool(tcpStack: TcpStack, masterIp: string, request: RidPoolRequest): RidPool | null {
  const { reply } = exchange<RidAllocationResponse>(tcpStack, masterIp, {
    kind: 'ridAllocationRequest', controller: request.controller,
    currentPool: request.currentPool === null ? null : encodeRidPool(request.currentPool),
  }, 'ridAllocationResponse');
  return decodeRidPool(reply?.pool ?? undefined);
}

export class ReplicationServerHandler {
  /**
   * `deviceId`/`bus` (PRD-Windows-Server-Advanced.md §5 P12) are optional —
   * omitted keeps behavior identical to before this phase. This handler
   * only publishes `replication.served`; a `ReplicationSignalRefreshActor`
   * subscribing elsewhere is what feeds a `ReplicationSignalStore`.
   * `ownIp` lets it annotate the served entry's site relation the same way
   * `replicateFrom` does on the puller side — omitted, it just skips that
   * (defaults to intra-site).
   */
  constructor(
    private readonly store: DirectoryStore,
    private readonly deviceId?: string,
    private readonly bus: IEventBus = detachedBus(),
    private readonly ownIp?: string,
    /** `repadmin /syncall ... /P` (push mode) handling — called with the notifying partner's address so this DC can pull from it right away. Omitted, syncNotify messages are ignored (this DC doesn't support being pushed to). */
    private readonly onSyncNotify?: (partnerIp: string) => void,
    /** PRD-Repadmin.md P1: answers a remote `repadmin`'s `statusRequest` with this DC's own replication log — omitted, statusRequest messages are ignored (a remote `repadmin` targeting this DC gets `Unable to contact target`). */
    private readonly getLog?: () => readonly ReplicationLogEntry[],
    /** PRD-Repadmin.md P8: `DISABLE_OUTBOUND_REPL` — when true, a `pullRequest` from any partner is refused with the real error message rather than served. Omitted/false: unchanged behavior. */
    private readonly isOutboundReplDisabled?: () => boolean,
    /** PRD-Repadmin.md P3: `repadmin /replicate <DestDC> <SourceDC> <NC>` when this DC is `<DestDC>` — called with `sourceIp` so this DC pulls from that specific partner right now, regardless of who dialed in. Omitted, triggerPull messages are ignored. */
    private readonly onTriggerPull?: (sourceIp: string) => ReplicationPullResult,
    /** PRD-Repadmin.md P6: answers `statusRequest`'s optional `objectDn` with that object's replication stamp (`null` if it doesn't exist on this DC). Omitted, `objectDn` requests always answer `null`. */
    private readonly getObjectMeta?: (dn: string) => EntryReplMeta | null,
    /** PRD-Repadmin.md P8: applies a remote `/options <DC> +|-OPTION` directly to this DC's own option set. Omitted, setOptionRequest messages are refused. */
    private readonly onSetOption?: (option: string, enabled: boolean) => boolean,
    private readonly getOptions?: () => readonly string[],
    private readonly getNamingContexts?: () => readonly string[],
  ) {}

  register(socket: TcpSocket): void {
    socket.onData((data) => {
      if (!(data instanceof Uint8Array)) return;
      let msg: ReplicationRequest;
      try {
        msg = JSON.parse(new TextDecoder().decode(data)) as ReplicationRequest;
      } catch { return; }

      if (msg.kind === 'syncNotify') {
        this.onSyncNotify?.(socket.remoteIp);
        const ack: ReplicationSyncNotifyAck = { kind: 'syncNotifyAck', ok: true };
        socket.send(new TextEncoder().encode(JSON.stringify(ack)));
        return;
      }
      if (msg.kind === 'triggerPull') {
        const result = this.onTriggerPull?.(msg.sourceIp) ?? { ...replicationFailure(RPC_S_CALL_FAILED), applied: 0 };
        const ack: ReplicationTriggerPullAck = { kind: 'triggerPullAck', ok: result.ok, applied: result.applied, error: result.error, status: result.status };
        socket.send(new TextEncoder().encode(JSON.stringify(ack)));
        return;
      }
      if (msg.kind === 'statusRequest') {
        const hostname = this.deviceId ?? this.store.dnsName.split('.')[0];
        const response: ReplicationStatusResponse = {
          kind: 'statusResponse',
          fqdn: `${hostname}.${this.store.dnsName}`,
          invocationId: this.store.getInvocationId(),
          log: [...(this.getLog?.() ?? [])],
          outboundVector: encodeHighWatermarkVector(this.store.getOutboundHighWatermark()),
          objectMeta: msg.objectDn !== undefined ? (this.getObjectMeta?.(msg.objectDn) ?? null) : undefined,
          options: [...(this.getOptions?.() ?? [])],
          namingContexts: [...(this.getNamingContexts?.() ?? [])],
        };
        socket.send(new TextEncoder().encode(JSON.stringify(response)));
        return;
      }
      if (msg.kind === 'setOptionRequest') {
        const ok = this.onSetOption?.(msg.option, msg.enabled) ?? false;
        const ack: ReplicationSetOptionAck = { kind: 'setOptionAck', ok };
        socket.send(new TextEncoder().encode(JSON.stringify(ack)));
        return;
      }
      if (msg.kind === 'ridAllocationRequest') {
        const pool = this.store.grantRidPool({ controller: msg.controller, currentPool: decodeRidPool(msg.currentPool ?? undefined) });
        const response: RidAllocationResponse = { kind: 'ridAllocationResponse', pool: pool === null ? null : encodeRidPool(pool) };
        socket.send(new TextEncoder().encode(JSON.stringify(response)));
        return;
      }
      if (msg.kind !== 'pullRequest') return;

      if (this.isOutboundReplDisabled?.()) {
        const response: ReplicationPullResponse = {
          kind: 'pullResponse', responderInvocationId: this.store.getInvocationId(), changes: [],
          status: ERROR_DS_DRA_SOURCE_DISABLED,
        };
        socket.send(new TextEncoder().encode(JSON.stringify(response)));
        return;
      }

      const requesterVector = decodeHighWatermarkVector(msg.requesterVector);
      const changes: ReplicatedObject[] = this.store.changesSince(requesterVector).map((entry) => ({
        dn: formatDN(entry.dn),
        attributes: this.store.replicatedAttributes(entry),
        stamp: entry.replMeta!,
      }));
      const response: ReplicationPullResponse = {
        kind: 'pullResponse', responderInvocationId: this.store.getInvocationId(), changes,
      };
      socket.send(new TextEncoder().encode(JSON.stringify(response)));

      const partnerAddress = socket.remoteIp;
      const partnerSite = this.store.siteForIp(partnerAddress);
      const ownSite = this.ownIp ? this.store.siteForIp(this.ownIp) : null;
      const siteRelation: 'intra-site' | 'inter-site' =
        ownSite !== null && partnerSite !== null && ownSite !== partnerSite ? 'inter-site' : 'intra-site';

      this.bus.publish({
        topic: 'replication.served',
        payload: {
          deviceId: this.deviceId ?? this.store.dnsName, invocationId: this.store.getInvocationId(),
          changesSent: changes.length, partnerAddress, siteRelation,
        },
      });
    });
  }
}

export interface ReplicationPullResult {
  ok: boolean;
  error?: string;
  status?: number;
  /** Number of objects the partner sent and this DC applied. */
  applied: number;
  /** PRD-Repadmin.md P2: the partner's invocationID, as returned in the pull response — lets the caller look up how caught-up it now is with that specific partner (`DirectoryStore.highestKnownUsnFor`) for `/showrepl`'s USN column. Unset on failure. */
  responderInvocationId?: string;
}

/** PRD-Windows-Server-Advanced.md §5 P6 — one past replication cycle, annotated by site (a minimal stand-in for a real replication event log; full observability arrives at §5 P12). */
export interface ReplicationLogEntry {
  readonly timestamp: number;
  readonly partnerAddress: string;
  readonly applied: number;
  readonly ok: boolean;
  readonly siteRelation: 'intra-site' | 'inter-site';
  /** 'inbound': this DC pulled from partnerAddress. 'outbound': this DC served a pull request from partnerAddress. Optional for callers predating this field (defaults to 'inbound', the only direction until §5 P12's served-side tracking). */
  readonly direction?: 'inbound' | 'outbound';
  /** Set when `ok` is false — the reason the pull failed (`Get-ADReplicationFailure`'s LastError). */
  readonly error?: string;
  readonly status?: number;
  /** PRD-Repadmin.md P2: the partner's invocationID, when this entry is an inbound pull that got a real reply — `/showrepl`'s USN column looks up `DirectoryStore.highestKnownUsnFor(remoteInvocationId)` with it. */
  readonly remoteInvocationId?: string;
}

/**
 * One replication cycle: dial `partnerIp`, send this DC's
 * outbound high-watermark vector, and apply every object the partner
 * returns — advancing this DC's record of how caught-up it is with the
 * partner (and, transitively, any DC the partner had already absorbed).
 */
export function pullReplication(
  tcpStack: TcpStack, partnerIp: string, localStore: DirectoryStore,
  /** PRD-Repadmin.md P8: `DISABLE_INBOUND_REPL` posed locally — the dial and exchange still happen (a real network round trip), but the received changes are discarded rather than applied. */
  opts: { inboundReplDisabled?: boolean } = {},
): ReplicationPullResult {
  const { failure, reply: response } = exchange<ReplicationPullResponse>(tcpStack, partnerIp, {
    kind: 'pullRequest', requesterVector: encodeHighWatermarkVector(localStore.getOutboundHighWatermark()),
  }, 'pullResponse');
  if (failure !== null) return { ...failure, applied: 0 };
  if (response.status !== undefined) return { ...replicationFailure(response.status), applied: 0 };
  if (opts.inboundReplDisabled) return { ...replicationFailure(ERROR_DS_DRA_SINK_DISABLED), applied: 0 };
  for (const change of response.changes) localStore.applyReplicatedEntry(change.dn, change.attributes, change.stamp);
  return { ok: true, applied: response.changes.length, responderInvocationId: response.responderInvocationId };
}

/**
 * PRD-Repadmin.md P1: dial `targetIp` and ask it for its own
 * replication status — the real-wire mechanism a remote `repadmin`
 * targeting a named DC uses instead of reading the caller's own local
 * state under a different label.
 */
export interface RemoteReplicationStatus {
  fqdn: string;
  invocationId: string;
  log: ReplicationLogEntry[];
  outboundVector: HighWatermarkVectorWire;
  /** Set only when the call passed `objectDn`: that object's replication stamp, or `null` if it doesn't exist on the target DC. */
  objectMeta?: EntryReplMeta | null;
  options?: string[];
  namingContexts?: string[];
}

export function queryRemoteReplicationStatus(
  tcpStack: TcpStack, targetIp: string, objectDn?: string,
): RemoteReplicationStatus | null {
  const { reply } = exchange<ReplicationStatusResponse>(tcpStack, targetIp, { kind: 'statusRequest', objectDn }, 'statusResponse');
  return reply && {
    fqdn: reply.fqdn, invocationId: reply.invocationId, log: reply.log, outboundVector: reply.outboundVector, objectMeta: reply.objectMeta, options: reply.options,
    namingContexts: reply.namingContexts,
  };
}

/**
 * PRD-Repadmin.md P8: `repadmin /options <DC> +|-OPTION` where `<DC>` is a
 * remote DC — dial it and set the option directly there.
 */
export function setRemoteOption(tcpStack: TcpStack, targetIp: string, option: string, enabled: boolean): boolean {
  return exchange<ReplicationSetOptionAck>(tcpStack, targetIp, { kind: 'setOptionRequest', option, enabled }, 'setOptionAck').reply?.ok ?? false;
}

/**
 * PRD-Repadmin.md P3: dial `destIp` and tell it to pull from
 * `sourceIp` right now — the remote-triggered form of `/replicate` used
 * when `<DestDC>` isn't the DC running the command.
 */
export function triggerRemotePull(tcpStack: TcpStack, destIp: string, sourceIp: string): ReplicationPullResult {
  const { failure, reply } = exchange<ReplicationTriggerPullAck>(tcpStack, destIp, { kind: 'triggerPull', sourceIp }, 'triggerPullAck');
  if (failure !== null) return { ...failure, applied: 0 };
  return { ok: reply.ok, applied: reply.applied, error: reply.error, status: reply.status };
}

/**
 * `repadmin /syncall ... /P` (push mode): dial `partnerIp` and
 * tell it to pull from us right now, instead of pulling changes ourselves.
 * The partner's `ReplicationServerHandler.onSyncNotify` hook is what
 * actually performs that pull.
 */
export function notifySyncNow(tcpStack: TcpStack, partnerIp: string): { ok: true } | ReplicationFailure {
  return exchange<ReplicationSyncNotifyAck>(tcpStack, partnerIp, { kind: 'syncNotify' }, 'syncNotifyAck').failure ?? { ok: true };
}
