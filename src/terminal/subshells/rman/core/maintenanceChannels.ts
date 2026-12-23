import { RMAN_ERRORS, rmanMessage, rmanStack } from './RmanMessages';
import { ORACLE_ERRORS, oracleError, osAdditionalInformation } from '@/database/oracle/OracleConfig';
import type { RmanError } from './RmanError';
import { ok, err, type Result } from './Result';
import type { ChannelSessions } from './channelSessions';

const ALLOCATION = /^ALLOCATE\s+CHANNEL\s+FOR\s+MAINTENANCE\s+DEVICE\s+TYPE\s+(DISK|SBT|SBT_TAPE)((?:\s+(?:MAXPIECESIZE\s+\d+\s*[KMG]?|FORMAT\s+'[^']*'|RATE\s+\d+\s*[KMG]?|PARMS\s+'[^']*'|CONNECT\s+(?:'[^']*'|"[^"]*")))*)$/i;

export const MAINTENANCE_ALLOCATION_COMMAND = /^ALLOCATE\s+CHANNEL\s+FOR\s+MAINTENANCE\b/i;

export const MAINTENANCE_CHANNEL_COMMANDS = /^(?:CROSSCHECK|DELETE|CHANGE)\b/i;

export function isMaintenanceAllocation(statement: string): boolean {
  return ALLOCATION.test(statement.trim());
}

export class MaintenanceChannels {
  private readonly open: string[] = [];

  constructor(private readonly sessions: ChannelSessions) {}

  get allocated(): boolean {
    return this.open.length > 0;
  }

  private attempts = 0;

  allocate(statement: string, failureTime: string, tnsnamesPath: string): Result<string[], RmanError> {
    const parsed = ALLOCATION.exec(statement.trim());
    const deviceType = parsed?.[1].toUpperCase() === 'DISK' ? 'DISK' : 'SBT_TAPE';
    const attempt = ++this.attempts;
    if (deviceType === 'SBT_TAPE') {
      return err(rmanStack(
        rmanMessage(RMAN_ERRORS.RMAN_03009_ALLOCATE, `ORA_MAINT_SBT_TAPE_${attempt}`, failureTime),
        oracleError(ORACLE_ERRORS.ORA_19554, 'SBT_TAPE', ''), ORACLE_ERRORS.ORA_27211, osAdditionalInformation(2),
      ));
    }
    const alias = /\bCONNECT\s+['"][^'"@]*@([^'"\s]+)['"]/i.exec(parsed?.[2] ?? '')?.[1];
    if (alias !== undefined) {
      return err(rmanStack(
        rmanMessage(RMAN_ERRORS.RMAN_12001, `ORA_MAINT_DISK_${attempt}`), RMAN_ERRORS.RMAN_10008, RMAN_ERRORS.RMAN_10003,
        oracleError(ORACLE_ERRORS.ORA_12154_ALIAS, alias, tnsnamesPath),
      ));
    }
    const name = `ORA_MAINT_DISK_${attempt}`;
    this.open.push(name);
    return ok([`allocated channel: ${name}`, `channel ${name}: SID=${this.sessions.sidOf(name)} device type=DISK`]);
  }

  release(): string[] {
    const lines = this.open.map(name => `released channel: ${name}`);
    this.open.forEach(name => this.sessions.release(name));
    this.open.length = 0;
    this.attempts = 0;
    return lines;
  }
}
