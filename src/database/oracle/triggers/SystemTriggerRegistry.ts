/**
 * SystemTriggerRegistry — catalogue of every database-level event
 * trigger registered through `CREATE TRIGGER … ON DATABASE/SCHEMA`.
 *
 * Holds the SystemTrigger objects and exposes the lookup methods the
 * OracleDatabase uses on each event. Separate from the
 * existing `storage.getAllTriggers()` (which is dedicated to
 * row-level table triggers) so the two pools stay independent.
 */

import { SystemTrigger, type TriggerEvent, type TriggerTiming } from './SystemTrigger';

export class SystemTriggerRegistry {
  private readonly triggers: SystemTrigger[] = [];

  register(t: SystemTrigger): void {
    const idx = this.triggers.findIndex(x => x.owner === t.owner && x.name === t.name);
    if (idx >= 0) this.triggers.splice(idx, 1);
    this.triggers.push(t);
  }

  has(owner: string, name: string): boolean {
    return this.triggers.some(trigger => trigger.owner === owner.toUpperCase() && trigger.name === name.toUpperCase());
  }

  drop(owner: string, name: string): boolean {
    const o = owner.toUpperCase(), n = name.toUpperCase();
    const idx = this.triggers.findIndex(x => x.owner === o && x.name === n);
    if (idx < 0) return false;
    this.triggers.splice(idx, 1);
    return true;
  }

  matching(event: TriggerEvent, timing: TriggerTiming, username: string): SystemTrigger[] {
    return this.suspended ? [] : this.triggers.filter(t => t.matches(event, timing, username));
  }

  private suspended = false;

  withoutFiring(run: () => void): void {
    const outer = this.suspended;
    this.suspended = true;
    try { run(); } finally { this.suspended = outer; }
  }

  /** Full snapshot — used by DBA_TRIGGERS' system-trigger rows. */
  list(): readonly SystemTrigger[] { return this.triggers; }

  capture(): () => void {
    const held = [...this.triggers];
    return () => { this.triggers.splice(0, this.triggers.length, ...held); };
  }

  byName(owner: string, name: string): SystemTrigger | undefined {
    const o = owner.toUpperCase(), n = name.toUpperCase();
    return this.triggers.find(x => x.owner === o && x.name === n);
  }
}
