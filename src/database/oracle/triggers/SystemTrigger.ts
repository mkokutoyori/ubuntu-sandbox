import { hostNowDate } from '../time/OracleHostClock';

export type TriggerTiming = 'BEFORE' | 'AFTER';

export const CATALOGUED_EVENT_ORDER = [
  'STARTUP', 'SHUTDOWN', 'SERVERERROR', 'LOGON', 'LOGOFF', 'CREATE', 'ALTER', 'DROP', 'ANALYZE', 'COMMENT', 'GRANT', 'REVOKE',
  'TRUNCATE', 'RENAME', 'ASSOCIATE STATISTICS', 'AUDIT', 'DISASSOCIATE STATISTICS', 'NOAUDIT', 'DDL', 'SUSPEND',
] as const;

export type TriggerEvent = typeof CATALOGUED_EVENT_ORDER[number];
export type TriggerScope = 'DATABASE' | 'SCHEMA';

const DATABASE_ONLY_NAMES: Readonly<Partial<Record<TriggerEvent, string>>> = { SERVERERROR: 'ERROR' };
const NOT_DDL: ReadonlySet<TriggerEvent> = new Set(['STARTUP', 'SHUTDOWN', 'SERVERERROR', 'LOGON', 'LOGOFF', 'SUSPEND']);

export interface SystemTriggerDefinition {
  owner: string;
  name: string;
  timing: TriggerTiming;
  events: readonly TriggerEvent[];
  scope: TriggerScope;
  scopeSchema: string | null;
  whenCondition: string | null;
  body: string;
  description: string;
  sourceText: string;
  enabled: boolean;
}

export class SystemTrigger {
  readonly owner: string;
  readonly name: string;
  readonly timing: TriggerTiming;
  readonly events: readonly TriggerEvent[];
  readonly scope: TriggerScope;
  readonly scopeSchema: string | null;
  readonly whenCondition: string | null;
  readonly body: string;
  readonly description: string;
  readonly sourceText: string;
  enabled: boolean;
  valid = true;
  lastFiredAt: Date | null = null;
  fireCount = 0;

  constructor(definition: SystemTriggerDefinition) {
    this.owner = definition.owner.toUpperCase();
    this.name = definition.name.toUpperCase();
    this.timing = definition.timing;
    this.events = CATALOGUED_EVENT_ORDER.filter(event => definition.events.includes(event));
    this.scope = definition.scope;
    this.scopeSchema = definition.scopeSchema?.toUpperCase() ?? null;
    this.whenCondition = definition.whenCondition;
    this.body = definition.body;
    this.description = definition.description;
    this.sourceText = definition.sourceText;
    this.enabled = definition.enabled;
  }

  get cataloguedEvents(): string {
    return `${this.events.map(event => DATABASE_ONLY_NAMES[event] ?? event).join(' OR ')} `;
  }

  matches(event: TriggerEvent, timing: TriggerTiming, username: string): boolean {
    if (!this.enabled || this.timing !== timing) return false;
    if (!this.events.includes(event) && !(this.events.includes('DDL') && !NOT_DDL.has(event))) return false;
    return this.scope === 'DATABASE' || this.scopeSchema === username.toUpperCase();
  }

  recordFiring(at: Date = hostNowDate()): void {
    this.lastFiredAt = at;
    this.fireCount++;
  }
}
