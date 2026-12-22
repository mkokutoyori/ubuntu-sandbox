/*
 * Probe: a TIMESTAMP or DATE column given COLUMN ... FORMAT aN. Measured on Oracle 19.3 EE (capture p19 of the session): the value is rendered with the NLS
 * format first, then fitted to the width, wrapping on the next line when it is too long; the simulator printed its internal text (2027-01-18 08:56:46.123).
 *
 * Discriminated by putting QueryResultRenderer.ts back: the 3 cases fall before the fix. Nothing passes either way; the lab is the plain session every SQL*Plus probe uses.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { createSQLPlusSession, resetAllOracleInstances } from '@/terminal/commands/database';

let session: ReturnType<typeof createSQLPlusSession>['session'];

beforeEach(() => {
  resetAllOracleInstances();
  const server = new LinuxServer('linux-server', 'srv');
  session = createSQLPlusSession(server.getId(), ['/', 'as', 'sysdba']).session;
});

const query = (...lines: string[]): string => lines.map((line) => session.processLine(line).output.join('\n')).at(-1) ?? '';

describe('a datetime column with FORMAT aN', () => {
  it('keeps the NLS format when it fits', () => {
    expect(query('COLUMN t FORMAT a32', "SELECT TO_TIMESTAMP('2027-01-18 08:56:46', 'YYYY-MM-DD HH24:MI:SS') t FROM dual;")).toMatch(/^18-JAN-27 08\.56\.46\.000000000 AM$/m);
  });

  it('wraps it when it does not', () => {
    expect(query('COLUMN t FORMAT a10', "SELECT TO_TIMESTAMP('2027-01-18 08:56:46', 'YYYY-MM-DD HH24:MI:SS') t FROM dual;")).toMatch(/^18-JAN-27\s*\n08\.56\.46\.0\n00000000 A\nM$/m);
  });

  it('prints a DATE as before', () => {
    expect(query('COLUMN d FORMAT a12', "SELECT TO_DATE('2027-01-18', 'YYYY-MM-DD') d FROM dual;")).toMatch(/^18-JAN-27$/m);
  });
});
