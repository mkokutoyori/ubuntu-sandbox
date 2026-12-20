/**
 * `%U` of an image copy, measured with RMAN 19.9.1 on the 19c container (ora19 for the control file, a throwaway ARCHIVELOG copy of it for the datafile):
 * - `backup as copy datafile 4 format '/tmp/cp/df_%U'` wrote `df_data_D-ORCLCDB_I-3022852627_TS-UNDOTBS1_FNO-4_0b5aemk7`, i.e. `data_D-%d_I-%I_TS-%N_FNO-%f_%u`;
 * - `backup as copy current controlfile format '/tmp/cf_%U'` wrote `cf_cf_D-ORCLCDB_id-3022852627_065adlrc`, i.e. `cf_D-%d_id-%I_%u`;
 * - a backup piece keeps `%u_%p_%c` (`backup as copy spfile format '/tmp/cp/sp_%U'` writes a backup piece, `sp_0f5aemkb_1_1`).
 * The simulator expanded every `%U` as the backup-piece form, so a datafile copy was named `df_<u>_1_1`.
 * Discriminated with git stash on src/terminal: the two image-copy cases fall; the WITNESS (a backup piece keeps `%u_%p_%c`, which the change does not touch)
 * passes either way.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SimulationClock, installSimulationClock, __resetSimulationClock } from '@/events/SimulationClock';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

function lab() {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); resetAllOracleInstances();
  installSimulationClock(new SimulationClock({ startPump: () => () => undefined, originMs: Date.UTC(2026, 11, 20, 7, 34, 31) }));
  const server = new LinuxServer('linux-server', 'DB1');
  const rman = (script: string): Promise<string> =>
    server.executeCommand(`printf '%s\\n' ${script.split('\n').map(line => `"${line}"`).join(' ')} | rman target /`);
  const written = (output: string): string => /(?:output file name|piece handle)=(\S+)/.exec(output)?.[1] ?? output;
  return { rman, written };
}

afterEach(() => { __resetSimulationClock(); });

describe('%U of an image copy', () => {
  it('names a datafile copy data_D-%d_I-%I_TS-%N_FNO-%f_%u', async () => {
    const { rman, written } = lab();
    const dbid = /DBID=(\d+)/.exec(await rman('list incarnation;'))![1];
    const output = await rman("backup as copy datafile 4 format '/tmp/df_%U';");
    expect(written(output)).toMatch(new RegExp(`^/tmp/df_data_D-ORCL_I-${dbid}_TS-[A-Z0-9_$#]+_FNO-4_[0-9a-v]{8}$`));
  });

  it('names a control file copy cf_D-%d_id-%I_%u', async () => {
    const { rman, written } = lab();
    const dbid = /DBID=(\d+)/.exec(await rman('list incarnation;'))![1];
    const output = await rman("backup as copy current controlfile format '/tmp/cf_%U';");
    expect(written(output)).toMatch(new RegExp(`^/tmp/cf_cf_D-ORCL_id-${dbid}_[0-9a-v]{8}$`));
  });

  it('WITNESS: a backup piece keeps %u_%p_%c', async () => {
    const { rman, written } = lab();
    const output = await rman("backup datafile 4 format '/tmp/bs_%U';");
    expect(written(output)).toMatch(/^\/tmp\/bs_[0-9a-v]{8}_1_1$/);
  });
});
