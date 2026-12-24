/**
 * LIST RESTORE POINT, measured on RMAN 23.26.4 (container ora, FREE, one restore point RP1 created with CREATE RESTORE POINT): `list restore point all` lists the restore points of the database
 * (`SCN`, `RSP Time` empty, `Type` empty unless guaranteed, `Time`, `Name`), `list restore point 'RP1'` and `list restore point rp1` select one by name (an unquoted name is upper-cased, a quoted one is compared as typed:
 * `'rp1'` matches nothing), a name that matches nothing prints the header and the rule only. The simulator printed the header only for every form, whatever the database held.
 * Discriminated with git stash on src/terminal: the 5 cases fall (the named forms were `unknown command`).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);
const HEADER = 'SCN              RSP Time  Type       Time      Name\n---------------- --------- ---------- --------- ----\n';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'CREATE RESTORE POINT RP1;');
});

describe('LIST RESTORE POINT', () => {
  it.each(['all', "'RP1'", 'rp1'])('%s lists RP1', (spec) => {
    expect(batch(`list restore point ${spec};`)).toMatch(new RegExp(`${HEADER.replace(/[-]/g, '\\-')}\\d+ +\\d\\d-[A-Z]{3}-\\d\\d RP1\\n`));
  });
  it.each(["'rp1'", "'nosuch'"])('%s matches nothing', (spec) => {
    const out = batch(`list restore point ${spec};`);
    expect(out).toContain(HEADER);
    expect(out).not.toContain('RP1');
  });
});
