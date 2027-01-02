/**
 * `repadmin` — real AD replication diagnostics/control (PRD-Repadmin.md,
 * building on PRD-Windows-Server-Advanced.md §5 P6/P12), driven by the
 * same `ReplicationLogEntry` log (inbound + outbound, via
 * `ReplicationSignalStore`) that backs `Get-ADReplicationConnection`/
 * `Get-ADReplicationFailure`, and by real network calls — `/syncall`
 * (`replicateFrom`/`notifySyncNow`), `/showrepl`/`/showconn`/`/showvector`/
 * `/showobjmeta`/`/bind`/`/latencies` against a remote DC
 * (`queryRemoteReplicationStatus`, PRD-Repadmin.md P1), `/replicate`
 * (`pullFrom`/`triggerRemoteReplicate`), and `/options` on a remote DC
 * (`setRemoteOption`).
 */
import { simulationNowMs } from '@/network/core/SystemClock';

import type { DirectoryStore } from './server/ad/DirectoryStore';
import type { ReplicationLogEntry, ReplicationPullResult } from './server/ad/replication/ReplicationSession';
import { NETWORK_REPLICATION_STATUSES } from './server/ad/replication/ReplicationSession';
import {
  dsaDnsAlias, dsaObjectGuid, invocationGuid, ntdsSettingsDn, replicationLinks, scheduledPartners, type ReplicationLink,
} from './server/ad/replication/ReplicationNeighbors';
import { dashedTimestamp } from './WinSystemCommands';
import type { HighWatermarkVectorWire } from './server/ad/replication/HighWatermarkVector';
import type { EntryReplMeta } from './server/ad/ldap/DirectoryTree';
import { WIN32_MESSAGES } from './Win32Messages';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export type NtdsOption = 'DISABLE_OUTBOUND_REPL' | 'DISABLE_INBOUND_REPL' | 'IS_GC' | 'DISABLE_SPN_REGISTRATION';
const NTDS_OPTION_BITS: Readonly<Record<NtdsOption, number>> = {
  IS_GC: 0x1, DISABLE_INBOUND_REPL: 0x2, DISABLE_OUTBOUND_REPL: 0x4, DISABLE_SPN_REGISTRATION: 0x10,
};

export function ntdsOptionBits(options: Iterable<NtdsOption>): number {
  return [...options].reduce((bits, option) => bits | NTDS_OPTION_BITS[option], 0);
}

export function isGlobalCatalog(optionBits: number): boolean {
  return (optionBits & NTDS_OPTION_BITS.IS_GC) !== 0;
}

export const NTDS_OPTION_NAMES: readonly NtdsOption[] = ['DISABLE_OUTBOUND_REPL', 'DISABLE_INBOUND_REPL', 'IS_GC', 'DISABLE_SPN_REGISTRATION'];

export interface DirectoryReplicationStatus {
  readonly fqdn: string;
  readonly hostname: string;
  readonly invocationId: string;
  readonly log: readonly ReplicationLogEntry[];
  readonly outboundVector: HighWatermarkVectorWire;
  readonly namingContexts: readonly string[];
  readonly options: readonly string[];
  readonly latencyMs?: number;
  readonly objectMeta?: EntryReplMeta | null;
}

export interface RepadminContext {
  readonly hostname: string;
  readonly fqdn: string;
  readonly store: DirectoryStore;
  readonly timezone: string;
  readonly options: ReadonlySet<NtdsOption>;
  statusOf(controller: string, objectDn?: string): DirectoryReplicationStatus | null;
  addressOf(controller: string): string | null;
  pullFrom(sourceIp: string): ReplicationPullResult;
  triggerPull(destinationIp: string, sourceIp: string): ReplicationPullResult;
  setOption(option: NtdsOption, enabled: boolean): void;
  setRemoteOption(targetIp: string, option: NtdsOption, enabled: boolean): boolean;
}

function unreachable(target: string): string {
  return `Unable to contact target: ${target}`;
}

function isSelf(ctx: RepadminContext, name: string): boolean {
  return name.toLowerCase() === ctx.fqdn.toLowerCase() || name.toLowerCase() === ctx.hostname.toLowerCase();
}

function timeOf(ctx: RepadminContext, entry: ReplicationLogEntry | null): string {
  return entry === null ? '(never)' : dashedTimestamp(ctx.timezone, entry.timestamp * 1000);
}

function statusCode(status: number): string {
  return `${status} (0x${status.toString(16)})`;
}

function controllerNames(ctx: RepadminContext): string[] {
  return ctx.store.listDomainControllers().map((dc) => dc.name).sort((a, b) => a.localeCompare(b));
}

function optionsLine(options: ReadonlySet<NtdsOption>): string {
  return options.size > 0 ? [...options].join(' ') : '(none)';
}

interface ShowReplOptions {
  readonly csv: boolean;
  readonly verbose: boolean;
  readonly errorsOnly: boolean;
  readonly outbound: boolean;
}

const CSV_HEADER = 'showrepl_COLUMNS,Destination DSA Site,Destination DSA,Naming Context,Source DSA Site,Source DSA,'
  + 'Transport Type,Number of Failures,Last Failure Time,Last Success Time,Last Failure Status';

function inboundLinks(ctx: RepadminContext, status: DirectoryReplicationStatus): ReplicationLink[] {
  return replicationLinks({ store: ctx.store, controller: status.hostname, log: status.log, direction: 'inbound' });
}

function csvRows(ctx: RepadminContext, status: DirectoryReplicationStatus): string[] {
  const site = ctx.store.siteForDc(status.hostname) ?? '';
  const links = inboundLinks(ctx, status);
  return status.namingContexts.flatMap((name) => links.map((link) => {
    const failed = link.consecutiveFailures > 0 ? link.lastAttempt : null;
    return [
      'showrepl_INFO', site, status.hostname, `"${name}"`, link.partnerSite ?? '', link.partner, 'RPC', String(link.consecutiveFailures),
      failed === null ? '0' : timeOf(ctx, failed), link.lastSuccess === null ? '0' : timeOf(ctx, link.lastSuccess), String(failed?.status ?? 0),
    ].join(',');
  }));
}

function attemptLines(ctx: RepadminContext, link: ReplicationLink): string[] {
  const attempted = `        Last attempt @ ${timeOf(ctx, link.lastAttempt)}`;
  if (link.lastAttempt === null || link.lastAttempt.ok) return [`${attempted} was successful.`];
  return [
    `${attempted} failed, result ${statusCode(link.lastAttempt.status ?? 0)}:`,
    `            ${link.lastAttempt.error ?? ''}`,
    `        ${link.consecutiveFailures} consecutive failure(s).`,
    `        Last success @ ${timeOf(ctx, link.lastSuccess)}.`,
  ];
}

function partnerLabel(link: ReplicationLink): string {
  return `${link.partnerSite ?? ''}\\${link.partner}`;
}

function neighborLines(ctx: RepadminContext, link: ReplicationLink, verbose: boolean): string[] {
  const applied = link.partnerInvocationId === null ? 0 : ctx.store.highestKnownUsnFor(link.partnerInvocationId);
  return [
    `    ${partnerLabel(link)} via RPC`,
    `        DSA object GUID: ${link.partnerGuid ?? ''}`,
    ...(verbose ? [
      `        Address: ${dsaDnsAlias(ctx.store, link.partner)}`,
      ...(link.partnerInvocationId === null ? [] : [`        DSA invocationID: ${invocationGuid(link.partnerInvocationId)}`]),
      '        SYNC_ON_STARTUP DO_SCHEDULED_SYNCS WRITEABLE',
      `        USNs: ${applied}/OU, ${applied}/PU`,
    ] : []),
    ...attemptLines(ctx, link),
  ];
}

function neighborSection(ctx: RepadminContext, title: string, namingContexts: readonly string[], links: readonly ReplicationLink[], verbose: boolean): string[] {
  return [
    `==== ${title} NEIGHBORS ======================================`, '',
    ...(links.length === 0 ? [] : namingContexts.flatMap((name) => [name, ...links.flatMap((link) => neighborLines(ctx, link, verbose)), ''])),
  ];
}

function failureSummary(ctx: RepadminContext, link: ReplicationLink): string[] {
  return [
    `Source: ${partnerLabel(link)}`,
    `******* ${link.consecutiveFailures} CONSECUTIVE FAILURES since ${timeOf(ctx, link.lastSuccess)}`,
    `Last error: ${statusCode(link.lastAttempt?.status ?? 0)}:`,
    `            ${link.lastAttempt?.error ?? ''}`,
    '',
  ];
}

function showReplOf(ctx: RepadminContext, named: string | undefined, status: DirectoryReplicationStatus, opts: ShowReplOptions): string[] {
  const wanted = (links: readonly ReplicationLink[]): readonly ReplicationLink[] =>
    (opts.errorsOnly ? links.filter((link) => link.consecutiveFailures > 0) : links);
  const inbound = wanted(inboundLinks(ctx, status));
  const outbound = opts.outbound
    ? replicationLinks({ store: ctx.store, controller: status.hostname, log: status.log, direction: 'outbound' })
    : null;
  return [
    '', `Repadmin: running command /showrepl against full DC ${named ?? 'localhost'}`,
    `${ctx.store.siteForDc(status.hostname) ?? ''}\\${status.hostname}`,
    `DSA Options: ${optionsLine(new Set(status.options as NtdsOption[]))}`,
    'Site Options: (none)',
    `DSA object GUID: ${dsaObjectGuid(ctx.store, status.hostname) ?? ''}`,
    `DSA invocationID: ${invocationGuid(status.invocationId)}`,
    '',
    ...neighborSection(ctx, 'INBOUND', status.namingContexts, inbound, opts.verbose),
    ...(outbound === null ? [] : neighborSection(ctx, 'OUTBOUND', status.namingContexts, outbound, opts.verbose)),
    ...inbound.filter((link) => link.consecutiveFailures > 0).flatMap((link) => failureSummary(ctx, link)),
  ];
}

function showRepl(ctx: RepadminContext, targetArg: string | undefined, opts: ShowReplOptions): string {
  const targets = targetArg === '*' ? controllerNames(ctx).map((name) => `${name}.${ctx.store.dnsName}`) : [targetArg];
  const answers = targets.map((target) => ({ target, status: ctx.statusOf(target ?? ctx.hostname) }));
  if (opts.csv) {
    return [CSV_HEADER, ...answers.flatMap(({ target, status }) => (status === null ? [unreachable(target ?? '')] : csvRows(ctx, status)))].join('\n');
  }
  return answers.flatMap(({ target, status }) => (status === null ? [unreachable(target ?? '')] : showReplOf(ctx, target, status, opts))).join('\n');
}

interface SummaryRow { oldestSuccessMs: number | null; neverSucceeded: boolean; fails: number; total: number; lastFailure: ReplicationLogEntry | null }

function deltaText(row: SummaryRow, nowMs: number): string {
  if (row.neverSucceeded || row.oldestSuccessMs === null) return '(unknown)'.padStart(26).padEnd(33);
  const seconds = Math.max(0, Math.floor((nowMs - row.oldestSuccessMs) / 1000));
  const two = (value: number): string => String(value).padStart(2, '0');
  const days = Math.floor(seconds / 86_400);
  if (days > 60) return '>60 days'.padStart(25).padEnd(33);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60);
  const text = `${days > 0 ? `${two(days)}d.` : ''}${hours > 0 ? `${two(hours % 24)}h:` : ''}${minutes > 0 ? `${two(minutes % 60)}m` : ''}:${two(seconds % 60)}s`;
  return text.padStart(33);
}

const UNANSWERED_SUMMARY_STATUS = 58;

function replSummary(ctx: RepadminContext): string {
  const nowMs = simulationNowMs();
  const sources = new Map<string, SummaryRow>();
  const destinations = new Map<string, SummaryRow>();
  const silent: string[] = [];
  const add = (rows: Map<string, SummaryRow>, name: string, link: ReplicationLink, count: number): void => {
    const row = rows.get(name) ?? { oldestSuccessMs: null, neverSucceeded: false, fails: 0, total: 0, lastFailure: null };
    const successMs = link.lastSuccess === null ? null : link.lastSuccess.timestamp * 1000;
    rows.set(name, {
      oldestSuccessMs: successMs === null ? row.oldestSuccessMs : Math.min(row.oldestSuccessMs ?? successMs, successMs),
      neverSucceeded: row.neverSucceeded || successMs === null,
      fails: row.fails + (link.consecutiveFailures > 0 ? count : 0),
      total: row.total + count,
      lastFailure: link.consecutiveFailures > 0 ? link.lastAttempt : row.lastFailure,
    });
  };
  const controllers = controllerNames(ctx);
  for (const name of controllers) {
    const status = ctx.statusOf(name);
    if (status === null) { silent.push(`${name}.${ctx.store.dnsName}`); continue; }
    for (const link of inboundLinks(ctx, status)) {
      if (link.lastAttempt === null) continue;
      add(sources, link.partner, link, status.namingContexts.length);
      add(destinations, name, link, status.namingContexts.length);
    }
  }
  const table = (title: string, rows: Map<string, SummaryRow>): string[] => [
    `${padToWidth(`${title} DSA`, 20)}largest delta    fails/total %%   error`,
    ...[...rows].sort(([a], [b]) => a.localeCompare(b)).map(([name, row]) => {
      const percent = Math.floor((row.fails * 100) / row.total);
      const error = row.lastFailure === null ? '' : `(${row.lastFailure.status ?? 0}) ${row.lastFailure.error ?? ''}`;
      return ` ${name}${deltaText(row, nowMs).slice(name.length)}${String(row.fails).padStart(5)} /${String(row.total).padStart(4)}${String(percent).padStart(5)}  ${error}`;
    }),
    '', '',
  ];
  return [
    `Replication Summary Start Time: ${dashedTimestamp(ctx.timezone, nowMs)}`, '',
    'Beginning data collection for replication summary, this may take awhile:',
    `  ${'.'.repeat(controllers.length + 3)}`, '', '',
    ...table('Source', sources),
    ...table('Destination', destinations),
    ...(silent.length === 0 ? [] : [
      'Experienced the following operational errors trying to retrieve replication information:',
      ...silent.map((fqdn) => `${String(UNANSWERED_SUMMARY_STATUS).padStart(12)} - ${fqdn}`),
    ]),
  ].join('\n');
}

function knownPartnerAddresses(log: readonly ReplicationLogEntry[]): string[] {
  return [...new Set(log.map((entry) => entry.partnerAddress))];
}

interface SyncEdge { readonly nearer: string; readonly farther: string }

function syncEdges(ctx: RepadminContext, home: string, acrossSites: boolean, adjacentOnly: boolean): SyncEdge[] {
  const reached = new Set([home.toLowerCase()]);
  const edges: SyncEdge[] = [];
  for (let frontier = [home]; frontier.length > 0;) {
    const next: string[] = [];
    for (const nearer of frontier) {
      for (const { dc, sameSite } of scheduledPartners(ctx.store, nearer)) {
        if ((!sameSite && !acrossSites) || reached.has(dc.name.toLowerCase())) continue;
        reached.add(dc.name.toLowerCase());
        edges.push({ nearer, farther: dc.name });
        next.push(dc.name);
      }
    }
    frontier = adjacentOnly ? [] : next;
  }
  return edges;
}

function replicateBetween(ctx: RepadminContext, destination: string, source: string): ReplicationPullResult {
  const sourceIp = ctx.addressOf(source);
  const destinationIp = ctx.addressOf(destination);
  if (sourceIp === null || destinationIp === null) return { ok: false, applied: 0, status: NETWORK_REPLICATION_STATUSES[0] };
  return isSelf(ctx, destination) ? ctx.pullFrom(sourceIp) : ctx.triggerPull(destinationIp, sourceIp);
}

interface SyncOutcome { readonly from: string; readonly to: string; readonly farther: string; readonly result: ReplicationPullResult }

const SYNC_IN_PROGRESS = 'CALLBACK MESSAGE: The following replication is in progress:';
const SYNC_COMPLETED = 'CALLBACK MESSAGE: The following replication completed successfully:';

function syncErrorLines(outcome: SyncOutcome, nameOf: (controller: string) => string, route: readonly string[]): string[] {
  const status = outcome.result.status ?? 0;
  const message = `    ${WIN32_MESSAGES.get(status) ?? outcome.result.error ?? ''}`;
  return NETWORK_REPLICATION_STATUSES.includes(status)
    ? [`Error contacting server ${nameOf(outcome.farther)} (network error): ${statusCode(status)}:`, message]
    : [`Error issuing replication: ${statusCode(status)}:`, message, ...route];
}

function syncAll(ctx: RepadminContext, args: readonly string[]): string {
  const flags = args.filter((arg) => arg.startsWith('/') && !/^\/force$/i.test(arg)).join('');
  const [homeArg, namingContext] = args.filter((arg) => !arg.startsWith('/'));
  const home = (homeArg ?? ctx.hostname).split('.')[0];
  const status = ctx.statusOf(homeArg ?? ctx.hostname);
  if (status === null) return unreachable(homeArg ?? ctx.hostname);
  const everyContext = flags.includes('A');
  const pushes = flags.includes('P');
  const shown = flags.includes('Q') ? 'fatal' : flags.includes('q') ? 'result' : 'all';
  const nameOf = (controller: string): string => (flags.includes('d') ? ntdsSettingsDn(ctx.store, controller) : dsaDnsAlias(ctx.store, controller));

  const edges = syncEdges(ctx, status.hostname, flags.includes('e'), flags.includes('j'));
  const outcomes: SyncOutcome[] = [];
  let fatal: SyncOutcome | null = null;
  for (const { nearer, farther } of pushes ? edges : [...edges].reverse()) {
    const [from, to] = pushes ? [nearer, farther] : [farther, nearer];
    const outcome = { from, to, farther, result: replicateBetween(ctx, to, from) };
    outcomes.push(outcome);
    if (flags.includes('a') && NETWORK_REPLICATION_STATUSES.includes(outcome.result.status ?? 0)) { fatal = outcome; break; }
  }

  const report = (): string[] => {
    const callbacks = outcomes.flatMap((outcome) => {
      const route = [`    From: ${nameOf(outcome.from)}`, `    To  : ${nameOf(outcome.to)}`];
      if (outcome.result.ok) return [SYNC_IN_PROGRESS, ...route, SYNC_COMPLETED, ...route];
      const [first, ...rest] = syncErrorLines(outcome, nameOf, route);
      const begun = NETWORK_REPLICATION_STATUSES.includes(outcome.result.status ?? 0) ? [] : [SYNC_IN_PROGRESS, ...route];
      return [...begun, `CALLBACK MESSAGE: ${first}`, ...rest];
    });
    if (fatal !== null) {
      const code = fatal.result.status ?? 0;
      const exit = [`SyncAll exited with fatal Win32 error: ${statusCode(code)}:`, `    ${WIN32_MESSAGES.get(code) ?? ''}`];
      return shown === 'all' ? [...callbacks, ...exit] : exit;
    }
    if (shown === 'fatal') return [];
    const failed = outcomes.filter((outcome) => !outcome.result.ok);
    const conclusion = failed.length === 0 ? ['SyncAll terminated with no errors.'] : [
      'SyncAll reported the following errors:',
      ...failed.flatMap((outcome) => syncErrorLines(outcome, nameOf, [`    From: ${nameOf(outcome.from)}`, `    To  : ${nameOf(outcome.to)}`])),
    ];
    return [...(shown === 'all' ? [...callbacks, 'CALLBACK MESSAGE: SyncAll Finished.'] : []), ...conclusion];
  };

  if (!everyContext) return [...(namingContext === undefined ? [] : [`Syncing partition: ${namingContext}`]), ...report()].join('\n');
  return [
    `Syncing all NC's held on ${home}.`,
    ...[...status.namingContexts].reverse().flatMap((name) => [`Syncing partition: ${name}`, ...report(), '']),
  ].join('\n');
}

function replicate(ctx: RepadminContext, args: string[]): string {
  const [destination, source, namingContext] = args;
  if (!destination || !source) return 'repadmin /replicate: usage is /replicate <DestDC> <SourceDC> <NC>';
  for (const name of [source, destination]) if (ctx.addressOf(name) === null) return unreachable(name);
  const held = ctx.store.getDomainDn();
  if (namingContext !== undefined && !(ctx.statusOf(ctx.hostname)?.namingContexts ?? [held]).some((name) => name.toLowerCase() === namingContext.toLowerCase())) {
    return replicaSyncFailure(BAD_NAMING_CONTEXT_STATUS);
  }
  const result = replicateBetween(ctx, destination, source);
  return result.ok ? `Sync from ${source} to ${destination} completed successfully.` : replicaSyncFailure(result.status ?? 0);
}

const BAD_NAMING_CONTEXT_STATUS = 8440;

function replicaSyncFailure(status: number): string {
  return `DsReplicaSync() failed with status ${statusCode(status)}:\n    ${WIN32_MESSAGES.get(status) ?? ''}`;
}

/** PRD-Repadmin.md P4: `/showconn [DC]` — this DC's (or a named DC's) connection objects. */
function showConn(ctx: RepadminContext, targetArg: string | undefined): string {
  const targetName = targetArg ?? ctx.fqdn;
  const target = ctx.statusOf(targetName);
  if (target === null) return unreachable(targetName);

  const partners = knownPartnerAddresses(target.log);
  if (partners.length === 0) return `Connections for ${target.fqdn}:\n(no connections)`;

  const lines = [`Connections for ${target.fqdn}:`];
  for (const addr of partners) {
    const name = ctx.store.dcForIp(addr) ?? addr;
    lines.push(
      `Connection --`,
      `    Connection name: ${name}-connection`,
      `    Enabled        : TRUE`,
      `    Server DN Name : ${name}`,
      `    TransportType: RPC`,
      `    AutoGenerated: No`,
      '',
    );
  }
  return lines.join('\n');
}

/** PRD-Repadmin.md P5: `/showvector <NC> [DC]`. */
function showVector(ctx: RepadminContext, args: string[]): string {
  const [nc, targetArg] = args;
  const targetName = targetArg ?? ctx.fqdn;
  const target = ctx.statusOf(targetName);
  if (target === null) return unreachable(targetName);

  const lines = [`Repl Up-To-Date Vector for ${nc ?? ctx.store.getDomainDn()}`, padToWidth('Invocation ID', 40) + 'USN'];
  if (target.outboundVector.length === 0) lines.push('(no known invocations yet)');
  for (const [invocationId, usn] of target.outboundVector) lines.push(`${padToWidth(invocationGuid(invocationId), 40)}${usn}`);
  return lines.join('\n');
}

/** PRD-Repadmin.md P6: `/showobjmeta <DC> <ObjectDN>`. Object-level only (not per-attribute) — the underlying `EntryReplMeta` model doesn't track attribute-granular history (§2.1 P6 assumed constraint). */
function showObjMeta(ctx: RepadminContext, args: string[]): string {
  const [dcArg, ...dnParts] = args;
  const dn = dnParts.join(' ');
  if (!dcArg || !dn) return 'repadmin /showobjmeta: usage is /showobjmeta <DC> <ObjectDN>';

  const status = ctx.statusOf(dcArg, dn);
  if (status === null) return unreachable(dcArg);
  const meta = status.objectMeta ?? null;
  if (meta === null) return `repadmin: object not found: ${dn}`;

  return [
    `${dn}`,
    'Attribute: (object-level only — this simulator does not track per-attribute replication metadata, see PRD-Repadmin.md §2.1 P6)',
    `    Ver   Originating DC                          Loc.USN  Org.USN  Org.Time/Date`,
    `    0x1   ${padToWidth(invocationGuid(meta.originatingInvocationId), 38)} ${padToWidth(String(meta.originatingUsn), 8)} ${meta.originatingUsn}   ${dashedTimestamp(ctx.timezone, meta.timestamp * 1000)}`,
  ].join('\n');
}

/** PRD-Repadmin.md P7: `/bind [DC]` — a real dial to confirm RPC reachability, distinct from anything else /showrepl-family does. */
function bind(ctx: RepadminContext, targetArg: string | undefined): string {
  const targetName = targetArg ?? ctx.fqdn;
  const target = ctx.statusOf(targetName);
  if (target === null) return unreachable(targetName);
  return `Bound to ${target.fqdn} using credentials (NULL)\n${target.fqdn} is alive (${target.latencyMs ?? 0} ms).`;
}

/** PRD-Repadmin.md P8: `/options [DC] [+|-OPTION]`. */
function options(ctx: RepadminContext, args: string[]): string {
  const flagArg = args.find(a => a.startsWith('+') || a.startsWith('-'));
  const targetArg = args.find(a => !a.startsWith('+') && !a.startsWith('-'));

  if (!flagArg) {
    const target = ctx.statusOf(targetArg ?? ctx.hostname);
    if (target === null) return unreachable(targetArg ?? ctx.hostname);
    return `Current DC Options: ${optionsLine(new Set(target.options as NtdsOption[]))}`;
  }

  const enabled = flagArg[0] === '+';
  const optionName = flagArg.slice(1).toUpperCase() as NtdsOption;
  if (!NTDS_OPTION_NAMES.includes(optionName)) return `repadmin: '${optionName}' is not a recognized DC option.`;

  if (targetArg === undefined || isSelf(ctx, targetArg)) {
    ctx.setOption(optionName, enabled);
    return `Current DC Options: ${optionsLine(ctx.options)}\nNew DC Options: ${optionsLine(ctx.options)}`;
  }

  const targetIp = ctx.addressOf(targetArg);
  if (targetIp === null) return unreachable(targetArg);
  const ok = ctx.setRemoteOption(targetIp, optionName, enabled);
  if (!ok) return unreachable(targetArg);
  return `[${targetArg}] New DC Options: option ${optionName} ${enabled ? 'set' : 'cleared'}.`;
}

/** PRD-Repadmin.md P9: replication in this simulator is synchronous (a `pullReplication()` call runs to completion before the caller regains control) — there is no asynchronous replication queue to report on, so `/queue` always reports empty. This is a documented, honest reflection of the model, not a gap. */
function queue(): string {
  return 'Queue contains 0 items.';
}

function failCache(ctx: RepadminContext): string {
  const status = ctx.statusOf(ctx.hostname);
  const failing = status === null ? [] : inboundLinks(ctx, status).filter((link) => link.consecutiveFailures > 0);
  if (failing.length === 0) return 'No entries in the failure cache.';
  return failing.map((link) =>
    `${link.partner}\tFirst failure: ${timeOf(ctx, link.firstFailure)}\tFailures: ${link.consecutiveFailures}\tLast error: ${statusCode(link.lastAttempt?.status ?? 0)} ${link.lastAttempt?.error ?? ''}`).join('\n');
}

function latencies(ctx: RepadminContext): string {
  const others = controllerNames(ctx).filter((name) => !isSelf(ctx, name)).map((name) => `${name}.${ctx.store.dnsName}`);
  if (others.length === 0) return 'No other domain controllers are known.';
  const answers = others.map((fqdn) => {
    const status = ctx.statusOf(fqdn);
    return status === null ? `${fqdn}\t${unreachable(fqdn)}` : `${fqdn}\t${status.latencyMs ?? 0} ms`;
  });
  return ['Repadmin: replication latency report', '', ...answers].join('\n');
}

function showReplRequest(args: readonly string[]): { target: string | undefined; opts: ShowReplOptions } {
  const has = (flag: string): boolean => args.some((arg) => arg.toLowerCase() === flag);
  return {
    target: args.find((arg) => !arg.startsWith('/')),
    opts: { csv: has('/csv'), verbose: has('/verbose'), errorsOnly: has('/errorsonly'), outbound: has('/repsto') || has('/all') },
  };
}

export function cmdRepadmin(ctx: RepadminContext, args: string[]): string {
  const sub = (args[0] ?? '').toLowerCase();
  switch (sub) {
    case '/showreps':
    case '/showrepl': {
      const { target, opts } = showReplRequest(args.slice(1));
      return showRepl(ctx, target, opts);
    }
    case '/replsum':
    case '/replsummary':
      return replSummary(ctx);
    case '/syncall':
      return syncAll(ctx, args.slice(1));
    case '/replicate':
      return replicate(ctx, args.slice(1));
    case '/showconn':
      return showConn(ctx, args[1]);
    case '/showvector':
      return showVector(ctx, args.slice(1));
    case '/showobjmeta':
      return showObjMeta(ctx, args.slice(1));
    case '/bind':
      return bind(ctx, args[1]);
    case '/options':
      return options(ctx, args.slice(1));
    case '/queue':
      return queue();
    case '/failcache':
      return failCache(ctx);
    case '/latencies':
      return latencies(ctx);
    case '/kcc':
      return 'This installation does not model automatic inter-site topology generation (no KCC); replication partners are declared explicitly. See PRD-Windows-Server-Advanced.md §2.2 and PRD-Repadmin.md §2.2.';
    default:
      return `repadmin: '${args[0] ?? ''}' is not a recognized command.\nrepadmin usage: repadmin /showrepl [DC] [/csv] [/verbose] [/errorsonly] [/repsto] [/all] | /replsummary | /syncall [DC] [/P] | /replicate <DestDC> <SourceDC> <NC> | /showconn [DC] | /showvector <NC> [DC] | /showobjmeta <DC> <ObjectDN> | /bind [DC] | /options [DC] [+|-OPTION] | /queue | /failcache | /latencies | /kcc`;
  }
}
