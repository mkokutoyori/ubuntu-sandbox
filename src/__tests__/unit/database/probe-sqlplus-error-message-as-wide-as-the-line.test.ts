/**
 * Measured on a real 19.3 (container ora19): the ORA-02292 message is 80 characters long. LINESIZE 80 prints it on one line, LINESIZE 79 cuts it after "record",
 * and LINESIZE 74 after "child" although "... child record" is exactly 74 characters long.
 *
 * Discriminated by restoring the previous comparison: the first case fails before; the two others pass either way (non-regression of the cut itself).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

let server: LinuxServer;

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

const refusal = async (linesize: number): Promise<string[]> => {
  const script = `create table zp_ (id number constraint zp_primary_key_ primary key);
create table zc_ (id number constraint zzzzzzzzzzzz references zp_(id));
insert into zp_ values (1);
insert into zc_ values (1);
set linesize ${linesize}
update zp_ set id = 5 where id = 1;`;
  const lines = String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
  return lines.slice(lines.indexOf('ERROR at line 1:') + 1).filter(line => line !== '');
};

const MESSAGE = 'ORA-02292: integrity constraint (SYS.ZZZZZZZZZZZZ) violated - child record found';

describe('a server message as wide as the line', () => {
  it('is printed whole when it is exactly LINESIZE long', async () => {
    expect(MESSAGE).toHaveLength(80);
    expect(await refusal(80)).toEqual([MESSAGE]);
  });

  it.each([[79, 'record'], [74, 'child']])('is cut at LINESIZE %i after "%s"', async (linesize, word) => {
    const cut = MESSAGE.indexOf(word) + word.length;
    expect(await refusal(linesize)).toEqual([MESSAGE.slice(0, cut), MESSAGE.slice(cut + 1)]);
  });
});
