/*
 * Probe: CONFIGURE CHANNEL [n] DEVICE TYPE DISK <options> (MAXOPENFILES, MAXPIECESIZE, RATE...) was accepted and thrown away: no store, no line in SHOW ALL or
 * SHOW CHANNEL, so a setting the operator typed and the machine "accepted" could not be read back. The simulator does not honour these options (a channel has no read
 * rate or open-file limit here): per the rule on accepted commands it stores them and renders them, and says so. They are kept as typed, whitespace collapsed, one per
 * channel number; the unnumbered line carries the FORMAT too, as before. CONFIGURE CHANNEL DEVICE TYPE DISK CLEAR; (Oracle Database Backup and Recovery Reference,
 * CONFIGURE: "CLEAR" returns the setting to its default) removes the line and the format. Spacing measured on RMAN 23.26.4: three spaces after FORMAT, sizes written `10 M`.
 *
 * Discriminated with git stash on src: 5 of 7 fall before the change; the witness (no channel setting, no line) and the format-only case pass either way.
 * Corrected since: the channel lines come in the order their records were written (measured on RMAN 19.9 and 23.26: default, 2, 1 configured in that order are
 * listed so), not the default first then by number as this probe first assumed without a measurement.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ora-chan', 100, 100);
});

const rman = async (...lines: string[]): Promise<string> =>
  String(await server.executeCommand(`rman target / <<'EOF'\n${lines.join('\n')}\nEOF`));
const shownSection = (output: string): string => output.slice(output.lastIndexOf('RMAN configuration parameters for database'));
const channelLines = (output: string): string[] => shownSection(output).split('\n').filter((line) => line.startsWith('CONFIGURE CHANNEL'));

describe('CONFIGURE CHANNEL options are stored and shown', () => {
  it('witness: no channel setting, no line', async () => {
    expect(channelLines(await rman('SHOW ALL;'))).toEqual([]);
  });
  it('witness: a format alone still gives its own line', async () => {
    expect(channelLines(await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U';", 'SHOW ALL;'))).toEqual(["CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/backup/%U';"]);
  });
  it('shows the options of the default channel', async () => {
    expect(channelLines(await rman('CONFIGURE CHANNEL DEVICE TYPE DISK MAXOPENFILES 16;', 'SHOW ALL;'))).toEqual(['CONFIGURE CHANNEL DEVICE TYPE DISK MAXOPENFILES 16;']);
  });
  it('shows a numbered channel under its number, in the order the channels were configured', async () => {
    const output = await rman('CONFIGURE CHANNEL 2 DEVICE TYPE DISK MAXPIECESIZE 2G;', 'CONFIGURE CHANNEL DEVICE TYPE DISK RATE 10M;', 'SHOW CHANNEL;');
    expect(channelLines(output)).toEqual(['CONFIGURE CHANNEL 2 DEVICE TYPE DISK MAXPIECESIZE 2 G;', 'CONFIGURE CHANNEL DEVICE TYPE DISK RATE 10 M;']);
  });
  it('replaces the format of the default channel with the options typed after it, as the numbered channels do', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U';", 'CONFIGURE CHANNEL DEVICE TYPE DISK MAXOPENFILES   8;', 'SHOW ALL;');
    expect(channelLines(output)).toEqual(['CONFIGURE CHANNEL DEVICE TYPE DISK MAXOPENFILES 8;']);
  });
  it('puts the format and the options typed together on one line', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U' MAXOPENFILES   8;", 'SHOW ALL;');
    expect(channelLines(output)).toEqual(["CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/backup/%U' MAXOPENFILES 8;"]);
  });
  it('replaces the options of a channel when it is configured again', async () => {
    const output = await rman('CONFIGURE CHANNEL DEVICE TYPE DISK MAXOPENFILES 16;', 'CONFIGURE CHANNEL DEVICE TYPE DISK MAXOPENFILES 4;', 'SHOW ALL;');
    expect(channelLines(output)).toEqual(['CONFIGURE CHANNEL DEVICE TYPE DISK MAXOPENFILES 4;']);
  });
  it('CLEAR removes the line and the format', async () => {
    const output = await rman("CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/backup/%U' MAXOPENFILES 8;", 'CONFIGURE CHANNEL DEVICE TYPE DISK CLEAR;', 'SHOW ALL;');
    expect(channelLines(output)).toEqual([]);
  });
});
