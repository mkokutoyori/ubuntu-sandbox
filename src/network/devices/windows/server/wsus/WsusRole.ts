import type { TcpStack, TcpSocket } from '@/network/tcp/TcpStack';
import { uuidFromSeed } from '../../../host/hardware/HardwareIdentity';
import {
  CUMULATIVE_UPDATES, updateByKb, updateTitle, type CumulativeUpdate,
} from '../../updates/WindowsReleases';
import { DEFINITION_KB, definitionUpdateTitle, definitionVersionAt, isNewerVersion } from '../../defender/DefenderCatalog';

export const WSUS_PORT = 8530;
export const ALL_COMPUTERS = 'All Computers';
export const UNASSIGNED_COMPUTERS = 'Unassigned Computers';

export type WsusApprovalAction = 'Install' | 'Uninstall' | 'NotApproved';
export type WsusApprovedState = 'NotApproved' | 'Install' | 'Uninstall' | 'Declined';
export type WsusInstallationState = 'InstalledOrNotApplicable' | 'Needed';

export interface WsusClientIdentity {
  readonly computer: string;
  readonly operatingSystem: string;
  readonly build: string;
  readonly revision: number;
  readonly targetGroup: string;
  readonly definitions?: string;
}

export interface WsusComputer extends WsusClientIdentity {
  readonly address: string;
  readonly group: string;
  readonly lastStatusMs: number;
}

export interface WsusUpdate {
  readonly id: string;
  readonly kbId: string;
  readonly title: string;
  readonly classification: string;
  readonly approved: WsusApprovedState;
  readonly installedOrNotApplicablePercentage: number | null;
  readonly computersNeeding: number;
}

export interface WsusOpResult { ok: boolean; message: string }

export interface WsusState {
  readonly groups: readonly string[];
  readonly declined: readonly string[];
  readonly approvals: ReadonlyArray<{ readonly group: string; readonly kbId: string; readonly action: WsusApprovalAction }>;
  readonly computers: readonly WsusComputer[];
  readonly products?: readonly string[];
  readonly definitions?: readonly string[];
}

export interface WsusProduct { readonly title: string; readonly id: string; readonly enabled: boolean }

export const DEFENDER_PRODUCT = 'Microsoft Defender Antivirus';
const PRODUCT_CATALOG: readonly string[] = [DEFENDER_PRODUCT, 'Microsoft Server operating system-21H2', 'Windows 11'];
const INITIAL_PRODUCTS: readonly string[] = PRODUCT_CATALOG.filter((title) => title !== DEFENDER_PRODUCT);

const definitionId = (version: string): string => `${DEFINITION_KB}:${version}`;

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export class WindowsWsusRole {
  private groups: string[] = [];
  private readonly declined = new Set<string>();
  private readonly approvals = new Map<string, Map<string, WsusApprovalAction>>();
  private readonly computers = new Map<string, WsusComputer>();

  constructor(private readonly nowMs: () => number) {}

  private products = new Set(INITIAL_PRODUCTS);
  private definitions: string[] = [];

  listCatalog(): WsusUpdate[] {
    return [...CUMULATIVE_UPDATES.map((update) => this.describe(update)), ...this.definitions.map((version) => this.describeDefinitions(version))];
  }

  listProducts(): WsusProduct[] {
    return PRODUCT_CATALOG.map((title) => ({ title, id: uuidFromSeed(`wsus-product:${title}`), enabled: this.products.has(title) }));
  }

  selectProduct(title: string, enabled: boolean): void {
    if (enabled) this.products.add(title);
    else this.products.delete(title);
  }

  synchroniseCatalog(): void {
    const latest = definitionVersionAt(this.nowMs());
    if (this.products.has(DEFENDER_PRODUCT) && !this.definitions.includes(latest)) this.definitions.push(latest);
  }

  definitionsFor(client: WsusClientIdentity, address: string): string | null {
    this.recordStatus(client, address);
    const group = this.groupOf(client);
    const newest = this.definitions.filter((version) => this.actionFor(definitionId(version), group) === 'Install')
      .reduce<string | null>((best, version) => (best === null || isNewerVersion(version, best) ? version : best), null);
    return newest !== null && isNewerVersion(newest, client.definitions ?? '0') ? newest : null;
  }

  private updateId(id: string): string | null {
    return updateByKb(id)?.kbId ?? this.definitions.map(definitionId).find((known) => known === id) ?? null;
  }

  listComputers(): WsusComputer[] { return [...this.computers.values()]; }

  listGroups(): string[] { return [ALL_COMPUTERS, UNASSIGNED_COMPUTERS, ...this.groups]; }

  createGroup(name: string): WsusOpResult {
    if (this.findGroup(name) !== null) return { ok: false, message: `A computer target group named "${name}" already exists.` };
    this.groups.push(name);
    return { ok: true, message: '' };
  }

  approve(updateId: string, targetGroup: string, action: WsusApprovalAction): WsusOpResult {
    const update = this.updateId(updateId);
    const group = this.findGroup(targetGroup);
    if (update === null) return { ok: false, message: `The update "${updateId}" was not found.` };
    if (group === null) return { ok: false, message: `The computer target group "${targetGroup}" was not found.` };
    const decisions = this.approvals.get(group) ?? new Map<string, WsusApprovalAction>();
    this.approvals.set(group, decisions);
    if (action === 'NotApproved') decisions.delete(update);
    else decisions.set(update, action);
    this.declined.delete(update);
    return { ok: true, message: '' };
  }

  decline(updateId: string): WsusOpResult {
    const update = this.updateId(updateId);
    if (update === null) return { ok: false, message: `The update "${updateId}" was not found.` };
    for (const decisions of this.approvals.values()) decisions.delete(update);
    this.declined.add(update);
    return { ok: true, message: '' };
  }

  synchronise(client: WsusClientIdentity, address: string): string[] {
    this.recordStatus(client, address);
    const group = this.groupOf(client);
    const applicable = CUMULATIVE_UPDATES
      .filter((update) => update.build === client.build && update.revision > client.revision && this.actionFor(update.kbId, group) === 'Install')
      .sort((a, b) => b.revision - a.revision);
    return applicable.slice(0, 1).map((update) => update.kbId);
  }

  recordStatus(client: WsusClientIdentity, address: string): void {
    const known = this.computers.get(client.computer.toLowerCase());
    this.computers.set(client.computer.toLowerCase(), { ...known, ...client, address, group: this.groupOf(client), lastStatusMs: this.nowMs() });
  }

  offers(id: string): boolean {
    return [...this.approvals.values()].some((decisions) => decisions.get(id) === 'Install');
  }

  exportState(): WsusState | null {
    const approvals = [...this.approvals].flatMap(([group, decisions]) => [...decisions].map(([kbId, action]) => ({ group, kbId, action })));
    const state: WsusState = { groups: [...this.groups], declined: [...this.declined], approvals, computers: this.listComputers() };
    const chosen = [...this.products].filter((title) => !INITIAL_PRODUCTS.includes(title));
    if (chosen.length === 0 && this.definitions.length === 0) return Object.values(state).every((list) => list.length === 0) ? null : state;
    return { ...state, products: [...this.products], definitions: [...this.definitions] };
  }

  restoreState(state: WsusState): void {
    this.groups = [...state.groups];
    if (state.products) this.products = new Set(state.products);
    this.definitions = [...(state.definitions ?? [])];
    for (const kbId of state.declined) this.declined.add(kbId);
    for (const { group, kbId, action } of state.approvals) this.approve(kbId, group, action);
    for (const computer of state.computers) this.computers.set(computer.computer.toLowerCase(), computer);
  }

  private findGroup(name: string): string | null { return this.listGroups().find((group) => sameName(group, name)) ?? null; }

  private groupOf(client: WsusClientIdentity): string {
    return this.groups.find((group) => sameName(group, client.targetGroup)) ?? UNASSIGNED_COMPUTERS;
  }

  private actionFor(kbId: string, group: string): WsusApprovalAction {
    return this.approvals.get(group)?.get(kbId) ?? this.approvals.get(ALL_COMPUTERS)?.get(kbId) ?? 'NotApproved';
  }

  private describe(update: CumulativeUpdate): WsusUpdate {
    const computers = this.listComputers();
    const needing = computers.filter((computer) => computer.build === update.build && computer.revision < update.revision).length;
    return { id: update.kbId, kbId: update.kbId, title: updateTitle(update), classification: 'Security Updates', ...this.standing(update.kbId, computers.length, needing) };
  }

  private describeDefinitions(version: string): WsusUpdate {
    const computers = this.listComputers().filter((computer) => computer.definitions !== undefined);
    const needing = computers.filter((computer) => isNewerVersion(version, computer.definitions!)).length;
    const id = definitionId(version);
    return { id, kbId: DEFINITION_KB, title: definitionUpdateTitle(version), classification: 'Definition Updates', ...this.standing(id, computers.length, needing) };
  }

  private standing(id: string, computers: number, needing: number): Pick<WsusUpdate, 'approved' | 'installedOrNotApplicablePercentage' | 'computersNeeding'> {
    const decision = [...this.approvals.values()].map((decisions) => decisions.get(id)).find((action) => action !== undefined);
    return {
      approved: this.declined.has(id) ? 'Declined' : (decision ?? 'NotApproved') as WsusApprovedState,
      installedOrNotApplicablePercentage: computers === 0 ? null : Math.round(((computers - needing) / computers) * 100),
      computersNeeding: needing,
    };
  }
}

type WsusRequest =
  | { readonly kind: 'synchronise' | 'report' | 'definitions'; readonly client: WsusClientIdentity }
  | { readonly kind: 'download'; readonly kbId: string };

type WsusReply =
  | { readonly kind: 'updates'; readonly kbIds: readonly string[] }
  | { readonly kind: 'reported' }
  | { readonly kind: 'definitions'; readonly version: string | null }
  | { readonly kind: 'content'; readonly content: string | null };

const encode = (message: WsusRequest | WsusReply): Uint8Array => new TextEncoder().encode(JSON.stringify(message));

function decode<T>(data: unknown): T | null {
  if (!(data instanceof Uint8Array)) return null;
  try { return JSON.parse(new TextDecoder().decode(data)) as T; } catch { return null; }
}

export class WsusServerHandler {
  constructor(private readonly role: WindowsWsusRole) {}

  register(socket: TcpSocket): void {
    socket.onData((data) => {
      const request = decode<WsusRequest>(data);
      const reply = request === null ? null : this.answer(request, socket.remoteIp);
      if (reply !== null) socket.send(encode(reply));
    });
  }

  private answer(request: WsusRequest, remoteIp: string): WsusReply | null {
    switch (request.kind) {
      case 'synchronise': return { kind: 'updates', kbIds: this.role.synchronise(request.client, remoteIp) };
      case 'definitions': return { kind: 'definitions', version: this.role.definitionsFor(request.client, remoteIp) };
      case 'report': this.role.recordStatus(request.client, remoteIp); return { kind: 'reported' };
      case 'download': return { kind: 'content', content: this.role.offers(request.kbId) ? `MSCF ${request.kbId}` : null };
      default: return null;
    }
  }
}

function exchange(tcpStack: TcpStack, address: string, port: number, request: WsusRequest): WsusReply | null {
  const socket = tcpStack.connect(address, port);
  if (!socket || socket.state !== 'established') return null;
  let reply: WsusReply | null = null;
  const unsubscribe = socket.onData((data) => { reply = decode<WsusReply>(data) ?? reply; });
  socket.send(encode(request));
  unsubscribe();
  socket.close();
  return reply;
}

export function syncWithWsus(tcpStack: TcpStack, address: string, port: number, client: WsusClientIdentity): string[] | null {
  const reply = exchange(tcpStack, address, port, { kind: 'synchronise', client });
  return reply?.kind === 'updates' ? [...reply.kbIds] : null;
}

export function reportToWsus(tcpStack: TcpStack, address: string, port: number, client: WsusClientIdentity): void {
  exchange(tcpStack, address, port, { kind: 'report', client });
}

export function downloadWsusUpdate(tcpStack: TcpStack, address: string, port: number, kbId: string): string | null {
  const reply = exchange(tcpStack, address, port, { kind: 'download', kbId });
  return reply?.kind === 'content' ? reply.content : null;
}

export function definitionsFromWsus(
  tcpStack: TcpStack, address: string, port: number, client: WsusClientIdentity,
): { readonly version: string | null } | null {
  const reply = exchange(tcpStack, address, port, { kind: 'definitions', client });
  if (reply?.kind !== 'definitions') return null;
  if (reply.version === null) return { version: null };
  return downloadWsusUpdate(tcpStack, address, port, definitionId(reply.version)) === null ? null : { version: reply.version };
}
