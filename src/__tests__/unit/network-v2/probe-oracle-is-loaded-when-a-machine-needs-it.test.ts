/*
 * Probe — Oracle is a module of its own (`src/adapters/oracle/OraclePlatform.ts`), loaded the first time something needs it. The suite loads it up front
 * (`loadedUpFrontInTests` in vite.config.ts), so each case forgets it first (`__forgetOraclePlatform`) and then takes one real way in: a typed command, a
 * script file, a script behind `sudo` (whose execution is synchronous), a database reached over the wire by a Linux and by a Windows client, SSH, the
 * TNS port opened by a program that is no Oracle client, a saved lab, a script written in an editor.
 * With `oracleWantedBy` answering null, 8 of 11 fall ("Oracle platform is not loaded"). Three pass either way: the listener, which loads the engine by
 * itself, and the two witnesses (an ordinary command loads nothing; a word that merely contains `rman` neither, and a caller that does not wait is told so).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __forgetOraclePlatform, loadedOraclePlatform, mentionsOracle, oraclePlatform } from '@/adapters/oracle/OraclePlatform';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Connection } from '@/store/networkStore';

const DATABASE = '10.0.0.2';
const QUESTION = 'select 6*7 as answer from dual;';

let server: LinuxServer;
let client: LinuxPC;
let windows: WindowsPC;

beforeEach(() => {
  server = new LinuxServer('linux-server', 'db', 0, 0);
  client = new LinuxPC('linux-pc', 'poste', 0, 0);
  windows = new WindowsPC('windows-pc', 'WINPC');
  const network = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  [server, client, windows].forEach((machine, index) => new Cable(`c${index}`).connect(machine.getPorts()[0], network.getPorts()[index]));
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress(DATABASE), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  windows.getPorts()[0].configureIP(new IPAddress('10.0.0.3'), mask);
  __forgetOraclePlatform();
});

describe('Oracle arrives when a machine needs it', () => {
  it('a typed sqlplus finds the engine', async () => {
    expect(await server.executeCommand(`echo "${QUESTION}" | sqlplus -s / as sysdba`)).toContain('42');
    expect(loadedOraclePlatform()).not.toBeNull();
  });

  it('a script that calls sqlplus finds it, and the line that starts it does not name Oracle', async () => {
    await server.executeCommand(`printf 'echo "${QUESTION}" | sqlplus -s / as sysdba\\n' > /root/report.sh`);
    __forgetOraclePlatform();
    expect(await server.executeCommand('bash /root/report.sh')).toContain('42');
  });

  it('so does a script behind sudo, called by another script: the secure_path of sudo has no Oracle, and the engine is there to say so', async () => {
    await server.executeCommand(`printf 'echo "${QUESTION}" | sqlplus -s / as sysdba\\n' > /root/report.sh`);
    await server.executeCommand(`printf 'bash /root/report.sh\\n' > /root/night.sh`);
    __forgetOraclePlatform();
    expect(await server.executeCommand('sudo bash /root/night.sh')).toContain('sqlplus: command not found');
    expect(loadedOraclePlatform()).not.toBeNull();
  });

  it('su to the owner of the database finds his account', async () => {
    expect((await server.executeCommand('su - oracle -c "id -un"')).trim()).toBe('oracle');
  });

  it('a Linux client reaches the database over the wire', async () => {
    expect(await client.executeCommand(`echo "${QUESTION}" | sqlplus -s system/oracle@//${DATABASE}:1521/ORCL`)).toContain('42');
  });

  it('a Windows client too', async () => {
    windows.installOracleInstantClient();
    expect(await windows.executeCommand(`sqlplus -s system/oracle@//${DATABASE}:1521/ORCL`, `${QUESTION}\nexit\n`)).toContain('42');
  });

  it('the listener answers a program that is no Oracle client, once the engine is there', async () => {
    client.getTcpStack().connect(DATABASE, 1521);
    await vi.waitFor(() => expect(loadedOraclePlatform()?.getRegisteredOracleDatabase(server.id)).toBeDefined());
  });

  it('a saved lab that holds a database brings the engine with it', async () => {
    await server.executeCommand('echo "create table system.marker (city varchar2(20));" | sqlplus -s / as sysdba');
    const saved = exportTopology('lab', new Map([[server.id, server]]), [] as Connection[]);
    __forgetOraclePlatform();
    const { deviceInstances, warnings } = await importTopology(JSON.parse(JSON.stringify(saved)));
    expect(warnings).toEqual([]);
    const [reopened] = [...deviceInstances.values()] as LinuxServer[];
    expect(await reopened.executeCommand('echo "select count(*) from system.marker;" | sqlplus -s / as sysdba')).toContain('0');
  });

  it('a script written in an editor loads the engine before anybody runs it', async () => {
    client.writeFileFromEditor('/root/night.sh', '#!/bin/bash\nrman target / <<EOF\nshow all;\nEOF\n');
    await vi.waitFor(() => expect(loadedOraclePlatform()).not.toBeNull());
  });

  it('WITNESS: an ordinary command loads nothing, on a server as on a workstation', async () => {
    await server.executeCommand('ls /etc | head -3');
    await client.executeCommand(`ping -c 1 ${DATABASE}`);
    expect(loadedOraclePlatform()).toBeNull();
  });

  it('WITNESS: a word is not enough when it is part of another, and a caller that does not wait is told so', () => {
    expect(['the permanent address', 'cat german.txt', 'port 15210'].filter(mentionsOracle)).toEqual([]);
    expect(() => oraclePlatform()).toThrow('Oracle platform is not loaded');
  });
});
