/*
 * Probe: CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '...' is stored (RmanConfig.channelFormat) and read by BACKUP, but SHOW ALL never printed it and SHOW CHANNEL
 * printed an invented pool line instead (measured on the Lumiere lab: after the company policy CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%d_%T_%U.bkp',
 * SHOW ALL listed nine unchanged lines around the missing one and SHOW CHANNEL answered "CONFIGURE CHANNEL ORA_DISK DEVICE TYPE DISK PARALLELISM 1 MAXOPENFILES 64;"),
 * so the administrator who checks the policy sees nothing of where the pieces go. Oracle Database Backup and Recovery Reference, SHOW, Example 3-64 (SHOW ALL): the
 * CONFIGURE CHANNEL line follows the ARCHIVELOG BACKUP COPIES lines and precedes CONFIGURE MAXSETSIZE; the command form is CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '...';
 * with one space after FORMAT in the documentation; measured on RMAN 23.26.4 the real tool prints three spaces after FORMAT, which the simulator now does. Fixed in ShowCommand.configurationLines, the single list SHOW ALL renders and SHOW <parameter> filters, so the two cannot diverge.
 *
 * SHOW CHANNEL also printed the engine's own pool defaults ("CONFIGURE CHANNEL ORA_DISK DEVICE TYPE DISK PARALLELISM 1 MAXOPENFILES 64;", not RMAN syntax and never configured by anyone) although the SHOW
 * page says it "Shows the CONFIGURE CHANNEL settings"; it now prints those settings and the channels a RUN allocated. The real text of SHOW CHANNEL with nothing configured was
 * searched in the documentation and on the web and not found: nothing is printed for that case, which is what the page's definition gives.
 *
 * Discriminated with git stash on src: 5 of 7 fell before the SHOW ALL fix and the 2 SHOW CHANNEL cases added since fall before theirs; the witness (SHOW ALL on a database with no configured channel format prints no CHANNEL line) and the
 * non-regression (SHOW RETENTION POLICY keeps printing only its own line) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ora-show', 100, 100);
});

const rman = async (...lines: string[]): Promise<string> =>
  String(await server.executeCommand(`rman target / <<'EOF'\n${lines.join('\n')}\nEOF`));

const shownSection = (output: string): string => output.slice(output.lastIndexOf('RMAN configuration parameters for database'));
const channelLines = (output: string): string[] => shownSection(output).split('\n').filter((line) => line.startsWith('CONFIGURE CHANNEL DEVICE TYPE'));

describe('the configured channel format is shown', () => {
  it('witness: SHOW ALL on a database with no configured channel format prints no CONFIGURE CHANNEL DEVICE TYPE line', async () => {
    const output = await rman('SHOW ALL;');
    expect(output).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED;');
    expect(channelLines(output)).toEqual([]);
  });

  it('SHOW ALL prints the line the administrator typed', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%d_%T_%U.bkp';", 'SHOW ALL;');
    expect(channelLines(output)).toEqual(["CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/backup/%d_%T_%U.bkp';"]);
  });

  it('SHOW ALL puts it after the ARCHIVELOG BACKUP COPIES line and before MAXSETSIZE', async () => {
    const lines = shownSection(await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U';", 'SHOW ALL;')).split('\n');
    const copies = lines.findIndex((line) => line.startsWith('CONFIGURE ARCHIVELOG BACKUP COPIES'));
    const channel = lines.findIndex((line) => line.startsWith('CONFIGURE CHANNEL DEVICE TYPE'));
    const maxsetsize = lines.findIndex((line) => line.startsWith('CONFIGURE MAXSETSIZE'));
    expect(copies).toBeGreaterThan(-1);
    expect(channel).toBe(copies + 1);
    expect(maxsetsize).toBe(channel + 1);
  });

  it('SHOW CHANNEL prints it as well', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U';", 'SHOW CHANNEL;');
    expect(channelLines(output)).toEqual(["CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/backup/%U';"]);
  });

  it('a second CONFIGURE CHANNEL FORMAT replaces the first in SHOW ALL', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/one/%U';", "CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/two/%U';", 'SHOW ALL;');
    expect(channelLines(output)).toEqual(["CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/two/%U';"]);
  });

  it('the format survives to a later session, as the rest of the configuration does', async () => {
    await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U';");
    expect(channelLines(await rman('SHOW ALL;'))).toEqual(["CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/backup/%U';"]);
  });

  it('SHOW CHANNEL with no configured channel prints no CONFIGURE CHANNEL line, the pool defaults not being settings', async () => {
    const output = await rman('SHOW CHANNEL;');
    expect(output).not.toContain('CONFIGURE CHANNEL');
    expect(output).not.toContain('MAXOPENFILES');
  });

  it('SHOW CHANNEL with a configured format prints that line alone', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U';", 'SHOW CHANNEL;');
    expect(output).not.toContain('ORA_DISK');
  });

  it('non-regression: SHOW RETENTION POLICY still prints its own line and no channel line', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U';", 'SHOW RETENTION POLICY;');
    expect(output).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1;');
    expect(channelLines(output)).toEqual([]);
  });
});
