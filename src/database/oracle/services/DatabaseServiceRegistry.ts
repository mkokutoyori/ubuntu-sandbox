export type DatabaseServiceKind = 'background' | 'users' | 'database' | 'xdb' | 'pluggable' | 'user';

export interface DatabaseService {
  readonly serviceId: number;
  readonly name: string;
  readonly networkName: string | null;
  readonly containerId: number;
  readonly containerName: string;
  readonly createdAt: Date;
  readonly kind: DatabaseServiceKind;
}

export type ServiceRefusal =
  | 'null-name' | 'null-network-name' | 'name-too-long' | 'name-exists' | 'network-name-exists'
  | 'unknown' | 'running' | 'not-running' | 'internal';

export const SERVICE_NAME_MAX_LENGTH = 64;
export const USERS_SERVICE = 'SYS$USERS';
export const BACKGROUND_SERVICE = 'SYS$BACKGROUND';
export const ROOT_CONTAINER_ID = 1;
export const ROOT_CONTAINER_NAME = 'CDB$ROOT';

export interface ServiceDefinition {
  readonly name: string;
  readonly networkName: string | null;
  readonly kind: DatabaseServiceKind;
  readonly containerId?: number;
  readonly containerName?: string;
  readonly createdAt?: Date;
}

const sameName = (a: string, b: string): boolean => a.toUpperCase() === b.toUpperCase();

const ALWAYS_RUNNING: ReadonlySet<DatabaseServiceKind> = new Set(['background', 'users', 'xdb']);
const CANNOT_STOP: ReadonlySet<DatabaseServiceKind> = new Set(['database', 'pluggable']);

export class DatabaseServiceRegistry {
  private readonly dictionary: DatabaseService[] = [];
  private readonly known = new Set<number>();
  private readonly running = new Set<number>();
  private nextServiceId = 1;

  constructor(private readonly now: () => Date) {}

  define(definition: ServiceDefinition): DatabaseService {
    const existing = this.find(definition.name, definition.containerId ?? ROOT_CONTAINER_ID);
    if (existing) return existing;
    const service: DatabaseService = {
      serviceId: this.nextServiceId++,
      name: definition.name,
      networkName: definition.networkName,
      containerId: definition.containerId ?? ROOT_CONTAINER_ID,
      containerName: definition.containerName ?? ROOT_CONTAINER_NAME,
      createdAt: definition.createdAt ?? this.now(),
      kind: definition.kind,
    };
    this.dictionary.push(service);
    return service;
  }

  find(name: string, containerId?: number): DatabaseService | undefined {
    return this.dictionary.find(s => sameName(s.name, name) && (containerId === undefined || s.containerId === containerId));
  }

  findRunningByNetworkName(networkName: string): DatabaseService | undefined {
    return this.runningServices().find(s => s.networkName !== null && sameName(s.networkName, networkName));
  }

  dictionaryServices(): DatabaseService[] {
    return [...this.dictionary];
  }

  knownServices(): DatabaseService[] {
    return this.dictionary.filter(s => this.known.has(s.serviceId));
  }

  runningServices(): DatabaseService[] {
    return this.dictionary.filter(s => this.running.has(s.serviceId));
  }

  isRunning(service: DatabaseService): boolean {
    return this.running.has(service.serviceId);
  }

  private refuseCreate(name: string, networkName: string, containerId: number): ServiceRefusal | null {
    if (name === '') return 'null-name';
    if (networkName === '') return 'null-network-name';
    if (name.length > SERVICE_NAME_MAX_LENGTH) return 'name-too-long';
    if (this.find(name, containerId)) return 'name-exists';
    if (this.dictionary.some(s => s.networkName !== null && sameName(s.networkName, networkName))) return 'network-name-exists';
    return null;
  }

  create(name: string, networkName: string, containerId: number, containerName: string): ServiceRefusal | null {
    const refusal = this.refuseCreate(name, networkName, containerId);
    if (refusal) return refusal;
    this.define({ name, networkName, kind: 'user', containerId, containerName });
    return null;
  }

  startByName(name: string, containerId: number): ServiceRefusal | null {
    const service = this.find(name, containerId);
    if (!service) return 'unknown';
    if (service.kind === 'database') return null;
    if (this.running.has(service.serviceId)) return 'running';
    this.start(service);
    return null;
  }

  stopByName(name: string, containerId: number): ServiceRefusal | null {
    const service = this.find(name, containerId);
    if (!service) return 'unknown';
    if (CANNOT_STOP.has(service.kind)) return 'internal';
    if (ALWAYS_RUNNING.has(service.kind)) return null;
    if (!this.running.has(service.serviceId)) return 'not-running';
    this.stop(service);
    return null;
  }

  deleteByName(name: string, containerId: number): ServiceRefusal | null {
    const service = this.find(name, containerId);
    if (!service) return 'unknown';
    if (this.running.has(service.serviceId)) return 'running';
    this.remove(service);
    return null;
  }

  start(service: DatabaseService): void {
    this.known.add(service.serviceId);
    this.running.add(service.serviceId);
  }

  stop(service: DatabaseService): void {
    this.running.delete(service.serviceId);
  }

  remove(service: DatabaseService): void {
    this.running.delete(service.serviceId);
    this.known.delete(service.serviceId);
    const index = this.dictionary.indexOf(service);
    if (index >= 0) this.dictionary.splice(index, 1);
  }

  removeContainer(containerId: number): void {
    for (const service of this.dictionary.filter(s => s.containerId === containerId)) this.remove(service);
  }

  instanceStarted(databaseService: DatabaseService): void {
    for (const service of this.dictionary) {
      if (service.kind === 'background' || service.kind === 'users') this.start(service);
    }
    this.known.add(databaseService.serviceId);
  }

  instanceStopped(): void {
    this.known.clear();
    this.running.clear();
  }
}
