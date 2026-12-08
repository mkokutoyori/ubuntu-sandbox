/**
 * ALTER SESSION SET NLS_* against Oracle Database Free 23.26.4 (docker, batteries b70-b75): the setting is validated (ORA-12705 for a language, territory, sort, calendar, comparison, length semantics, numeric characters or boolean that the
 * server does not know, ORA-01821 for a date format it cannot parse, ORA-00922 for an NLS parameter that does not exist) and is read back by NLS_SESSION_PARAMETERS and V$NLS_PARAMETERS; NLS_TERRITORY resets the currency, numeric characters and
 * date / time formats to the territory's own, NLS_LANGUAGE resets NLS_DATE_LANGUAGE and NLS_SORT; SHOW PARAMETER lists the text typed for a parameter set in the session. The territory, language and sort tables are the ones V$NLS_VALID_VALUES returns
 * on the container, the per-territory defaults were read by setting each of the 163 territories.
 * Not closed (TODO.md): the effect of the settings on TO_CHAR / sorting / the language of messages, the ISDEPRECATED flag of V$NLS_VALID_VALUES.
 * Discrimination (git stash -- src/database): 16 of 20 cases fail before; the witness (the default view), the NLS_DATE_FORMAT case, the ORA-01821 refusal pass either way (they pin what already matched).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);
const value = (name: string) => `select 'V=' || value from nls_session_parameters where parameter = '${name}';`;
const read = (out: string) => out.match(/V=(.*)/)?.[1]?.trim();

describe('ALTER SESSION SET NLS_*', () => {
  it('witness: the default session is AMERICAN_AMERICA', async () => {
    expect(read(await sql(value('NLS_TERRITORY')))).toBe('AMERICA');
  });
  it('NLS_DATE_FORMAT reaches the view', async () => {
    expect(read(await sql("alter session set nls_date_format='YYYY-MM-DD';", value('NLS_DATE_FORMAT')))).toBe('YYYY-MM-DD');
  });
  it('NLS_TERRITORY resets the territory defaults', async () => {
    const out = await sql("alter session set nls_territory='GERMANY';", "select 'V=' || parameter || '=' || value from nls_session_parameters where parameter in ('NLS_DATE_FORMAT','NLS_NUMERIC_CHARACTERS','NLS_ISO_CURRENCY','NLS_TIME_FORMAT');");
    expect(out).toContain('V=NLS_DATE_FORMAT=DD.MM.RR');
    expect(out).toContain('V=NLS_NUMERIC_CHARACTERS=,.');
    expect(out).toContain('V=NLS_ISO_CURRENCY=GERMANY');
    expect(out).toContain('V=NLS_TIME_FORMAT=HH24:MI:SSXFF');
  });
  it('NLS_LANGUAGE resets NLS_DATE_LANGUAGE and NLS_SORT', async () => {
    const out = await sql("alter session set nls_language='FRENCH';", "select 'V=' || parameter || '=' || value from nls_session_parameters where parameter in ('NLS_LANGUAGE','NLS_DATE_LANGUAGE','NLS_SORT');");
    expect(out).toContain('V=NLS_LANGUAGE=FRENCH');
    expect(out).toContain('V=NLS_DATE_LANGUAGE=FRENCH');
    expect(out).toContain('V=NLS_SORT=FRENCH');
  });
  it('NLS_SORT, NLS_COMP, NLS_LENGTH_SEMANTICS and NLS_CALENDAR reach both views', async () => {
    const out = await sql("alter session set nls_sort=binary_ci;", "alter session set nls_comp=linguistic;", "alter session set nls_length_semantics=char;", "alter session set nls_calendar='thai buddha';",
      "select 'V=' || parameter || '=' || value from v$nls_parameters where parameter in ('NLS_SORT','NLS_COMP','NLS_LENGTH_SEMANTICS','NLS_CALENDAR');");
    expect(out).toContain('V=NLS_SORT=BINARY_CI');
    expect(out).toContain('V=NLS_COMP=LINGUISTIC');
    expect(out).toContain('V=NLS_LENGTH_SEMANTICS=CHAR');
    expect(out).toContain('V=NLS_CALENDAR=Thai Buddha');
  });
  it('NLS_TIMESTAMP_FORMAT reaches the view', async () => {
    expect(read(await sql("alter session set nls_timestamp_format='YYYY-MM-DD HH24:MI:SS.FF3';", value('NLS_TIMESTAMP_FORMAT')))).toBe('YYYY-MM-DD HH24:MI:SS.FF3');
  });
  it('NLS_NUMERIC_CHARACTERS reaches the view', async () => {
    expect(read(await sql("alter session set nls_numeric_characters=';:';", value('NLS_NUMERIC_CHARACTERS')))).toBe(';:');
  });
  it.each([
    ["nls_territory='NOWHERE'", 'ORA-12705'],
    ["nls_language='KLINGON'", 'ORA-12705'],
    ['nls_sort=nonsense', 'ORA-12705'],
    ["nls_calendar='Hebrew'", 'ORA-12705'],
    ['nls_comp=foo', 'ORA-12705'],
    ['nls_length_semantics=foo', 'ORA-12705'],
    ["nls_numeric_characters='..'", 'ORA-12705'],
    ["nls_date_format='bogus'", 'ORA-01821'],
    ["nls_bogus='x'", 'ORA-00922'],
  ])('refuses %s', async (assignment, code) => {
    expect(await sql(`alter session set ${assignment};`)).toContain(code);
  });
  it('a refused value leaves the session unchanged', async () => {
    expect(read(await sql("alter session set nls_territory='NOWHERE';", value('NLS_TERRITORY')))).toBe('AMERICA');
  });
  it('SHOW PARAMETER lists the typed text of a setting made in the session', async () => {
    const out = await sql("alter session set nls_calendar='thai buddha';", 'alter session set nls_sort=binary_ai;', 'show parameter nls_calendar', 'show parameter nls_sort');
    expect(out).toMatch(/nls_calendar\s+string\s+thai buddha/);
    expect(out).toMatch(/nls_sort\s+string\s+BINARY_AI/);
  });
  it('V$NLS_PARAMETERS lists the 19 rows of the real view, CON_ID included', async () => {
    const out = await sql("select 'V=' || count(*) || '/' || max(con_id) from v$nls_parameters;");
    expect(read(out)).toBe('19/1');
  });
  it('NLS_DATABASE_PARAMETERS ignores the session settings and keeps the database defaults', async () => {
    const out = await sql("alter session set nls_territory='GERMANY';", "select 'V=' || parameter || '=' || value from nls_database_parameters where parameter in ('NLS_TERRITORY','NLS_DATE_FORMAT','NLS_CURRENCY','NLS_CHARACTERSET');");
    expect(out).toContain('V=NLS_TERRITORY=AMERICA');
    expect(out).toContain('V=NLS_DATE_FORMAT=DD-MON-RR');
    expect(out).toContain('V=NLS_CURRENCY=$');
    expect(out).toContain('V=NLS_CHARACTERSET=AL32UTF8');
  });
  it('V$NLS_VALID_VALUES carries the real tables', async () => {
    const out = await sql("select 'V=' || parameter || '=' || count(*) from v$nls_valid_values group by parameter order by 1;");
    expect(out).toContain('V=CHARACTERSET=268');
    expect(out).toContain('V=LANGUAGE=85');
    expect(out).toContain('V=SORT=176');
    expect(out).toContain('V=TERRITORY=163');
  });
});
