/**
 * Measured on a real 19.3 (container ora19): TO_TIMESTAMP_TZ reads TZH, TZM and TZR, takes the zone of the session when the text gives none, and reads a
 * text without format through NLS_TIMESTAMP_TZ_FORMAT; TO_TIMESTAMP and TO_DATE refuse the zone elements, and TO_TIMESTAMP without format reads
 * NLS_TIMESTAMP_FORMAT.
 * Before: TO_TIMESTAMP_TZ was ORA-00904 and TO_TIMESTAMP without format read YYYY-MM-DD HH24:MI:SS.
 * Four of the five cases fall before the change; the WITNESS (the refusals of TO_TIMESTAMP and TO_DATE) passes either way.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('TO_TIMESTAMP_TZ', () => {
  let server: LinuxServer;
  const sql = async (expression: string): Promise<string> => String(await server.executeCommand(
    `su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nSET PAGESIZE 0 LINESIZE 200\nSELECT ${expression} FROM dual;\nEXIT\nEOF`)).trim();

  beforeAll(() => { server = new LinuxServer('linux-server', 'ORA', 0, 0); });

  it('WITNESS: TO_TIMESTAMP and TO_DATE refuse the zone elements', async () => {
    expect(await sql("TO_TIMESTAMP('2024-03-05 +05:30','YYYY-MM-DD TZH:TZM')")).toContain('ORA-01821: date format not recognized');
    expect(await sql("TO_DATE('2024-03-05 +05','YYYY-MM-DD TZH')")).toContain('ORA-01821: date format not recognized');
  });

  it('reads the zone written in the text', async () => {
    expect(await sql("TO_TIMESTAMP_TZ('2024-03-05 10:00:00 +05:30','YYYY-MM-DD HH24:MI:SS TZH:TZM')")).toBe('05-MAR-24 10.00.00.000000000 AM +05:30');
    expect(await sql("TO_TIMESTAMP_TZ('2024-03-05 10:00:00 -5','YYYY-MM-DD HH24:MI:SS TZH')")).toBe('05-MAR-24 10.00.00.000000000 AM -05:00');
    expect(await sql("TO_TIMESTAMP_TZ('2024-03-05 10:00:00.123456789 +02:00','YYYY-MM-DD HH24:MI:SS.FF TZR')")).toBe('05-MAR-24 10.00.00.123456789 AM +02:00');
  });

  it('takes the zone of the session when the text has none', async () => {
    expect(await sql("TO_TIMESTAMP_TZ('2024-03-05 10:00:00','YYYY-MM-DD HH24:MI:SS TZH:TZM')")).toMatch(/^05-MAR-24 10\.00\.00\.000000000 AM [+-]\d\d:\d\d$/);
  });

  it('reads a text without format through the NLS formats', async () => {
    expect(await sql("TO_TIMESTAMP_TZ('05-MAR-24 10.00.00.000000 AM +01:00')")).toBe('05-MAR-24 10.00.00.000000000 AM +01:00');
    expect(await sql("TO_TIMESTAMP('05-MAR-24 10.00.00.000000 AM')")).toMatch(/^05-MAR-24 10\.00\.00\.0+ AM$/);
  });

  it('refuses an unknown region, a month and a remaining text', async () => {
    expect(await sql("TO_TIMESTAMP_TZ('2024-03-05 10:00:00 Zorg/Lub','YYYY-MM-DD HH24:MI:SS TZR')")).toContain('ORA-01882: timezone region not found');
    expect(await sql("TO_TIMESTAMP_TZ('2024-13-05','YYYY-MM-DD')")).toContain('ORA-01843: not a valid month');
    expect(await sql("TO_TIMESTAMP_TZ('2024-03-05 10:00:00 +05:30','YYYY-MM-DD HH24:MI:SS')")).toContain('ORA-01830: date format picture ends before converting entire input string');
  });
});
