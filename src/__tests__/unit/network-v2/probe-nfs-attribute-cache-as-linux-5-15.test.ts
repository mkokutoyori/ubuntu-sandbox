/**
 * The NFS client answers the questions of the shell from its attribute and name
 * caches, and goes back to the server at open().
 *
 * Authority: Linux v5.15, fs/nfs/dir.c (nfs_check_verifier, nfs_neg_need_reval,
 * nfs_lookup_verify_inode), fs/nfs/inode.c (nfs_attribute_timeout,
 * nfs_update_inode, nfs_wcc_update_inode), fs/nfs/fs_context.c (ac, cto,
 * actimeo, acregmin..acdirmax, lookupcache) and the defaults of
 * include/uapi/linux/nfs_fs.h (3, 60, 30 and 60 seconds).
 *
 * Before, every path question of one line went on the wire: 27 LOOKUP and
 * GETATTR pairs for `echo hello > /mnt/share/report.txt`.
 * A shorter file written over a longer one also kept the end of the old one, and
 * `truncate -s` filled the file with zeros: the client never sent the SETATTR
 * of the size that O_TRUNC and truncate(2) are.
 *
 * Against the parent commit 14 of the 23 cases fall. The 9 that pass either way:
 * the WITNESS, `noac` and `lookupcache=positive` (asking the server each time is
 * what the client did), the file replaced on the server, and the five changes
 * made by this machine (non-regression: a cache must not hide them).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { TcpRpcTransport } from '@/network/nfs/NfsClient';
import { NfsProcedure } from '@/network/nfs/wire/NfsConstants';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

const SHARE = '/srv/share';
const HERE = '/mnt/share';
const PROCEDURE_WORD = 20;

let lab: RmanLab;
let calls: string[];

const client = (line: string): string => lab.sh(lab.prod, line);
const server = (line: string): string => lab.sh(lab.dr, line);
const during = (line: string): string[] => {
  calls = [];
  client(line);
  return calls;
};
const count = (names: readonly string[], name: string): number => names.filter((n) => n === name).length;
const remount = (options: string): void => {
  client(`umount ${HERE}`);
  client(`mount -t nfs -o ${options} ${lab.drIp}:${SHARE} ${HERE}`);
};
const pause = (seconds: number): string => client(`sleep ${seconds}`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  vi.restoreAllMocks();
  const original = TcpRpcTransport.prototype.call;
  vi.spyOn(TcpRpcTransport.prototype, 'call').mockImplementation(function (this: TcpRpcTransport, ip, port, request) {
    if (port === 2049) calls?.push(NfsProcedure[new DataView(request.buffer, request.byteOffset).getUint32(PROCEDURE_WORD)]);
    return original.call(this, ip, port, request);
  });
  lab = await buildRmanLab();
  server(`mkdir -p ${SHARE}/d; chmod 777 ${SHARE}; echo "${SHARE} 10.10.10.0/24(rw,sync,no_root_squash)" > /etc/exports`);
  server('systemctl start rpcbind');
  server('systemctl start nfs-kernel-server');
  server(`echo one > ${SHARE}/a.txt`);
  client(`mkdir -p ${HERE}`);
  client(`mount -t nfs ${lab.drIp}:${SHARE} ${HERE}`);
});

describe('what goes on the wire', () => {
  it('WITNESS: a file written here is on the server and reads back', () => {
    client(`echo hello > ${HERE}/report.txt`);
    expect(server(`cat ${SHARE}/report.txt`)).toBe('hello');
    expect(client(`cat ${HERE}/report.txt`)).toBe('hello');
  });

  it('a new file costs one LOOKUP, one CREATE and one WRITE', () => {
    const sent = during(`echo hello > ${HERE}/report.txt`);
    expect(count(sent, 'LOOKUP')).toBe(1);
    expect(count(sent, 'CREATE')).toBe(1);
    expect(count(sent, 'WRITE')).toBe(1);
    expect(count(sent, 'GETATTR')).toBeLessThanOrEqual(3);
  });

  it('a second stat within three seconds sends nothing', () => {
    client(`stat ${HERE}/a.txt`);
    expect(during(`stat ${HERE}/a.txt`)).toEqual([]);
  });

  it('open() revalidates each time, and nocto does not', () => {
    client(`cat ${HERE}/a.txt`);
    expect(during(`cat ${HERE}/a.txt`)).toEqual(expect.arrayContaining(['GETATTR', 'READ']));
    remount('nocto');
    client(`cat ${HERE}/a.txt`);
    expect(during(`cat ${HERE}/a.txt`)).toEqual(['READ']);
  });

  it('noac asks the server for every attribute', () => {
    remount('noac');
    client(`stat ${HERE}/a.txt`);
    expect(count(during(`stat ${HERE}/a.txt`), 'GETATTR')).toBeGreaterThan(0);
  });
});

describe('what the other machine changed', () => {
  const size = (): string => client(`stat -c %s ${HERE}/a.txt`);

  it('is seen by stat after acregmin, and by open() at once', () => {
    expect(size()).toBe('4');
    pause(1);
    server(`echo longer > ${SHARE}/a.txt`);
    expect(size()).toBe('4');
    expect(client(`cat ${HERE}/a.txt`)).toBe('longer');
    expect(size()).toBe('7');
    pause(1);
    server(`echo x > ${SHARE}/a.txt`);
    expect(size()).toBe('7');
    pause(3);
    expect(size()).toBe('2');
  });

  it('acregmin, actimeo and noac set the delay', () => {
    remount('actimeo=10');
    expect(size()).toBe('4');
    pause(1);
    server(`echo longer > ${SHARE}/a.txt`);
    pause(8);
    expect(size()).toBe('4');
    pause(2);
    expect(size()).toBe('7');
    remount('noac');
    expect(size()).toBe('7');
    server(`echo x > ${SHARE}/a.txt`);
    expect(size()).toBe('2');
  });

  it('the delay of a file that does not change doubles up to acregmax', () => {
    client(`stat ${HERE}/a.txt`);
    for (const wait of [3, 6, 12]) {
      expect(during(`stat ${HERE}/a.txt`)).toEqual([]);
      pause(wait);
      expect(during(`stat ${HERE}/a.txt`)).toEqual(['GETATTR']);
    }
    pause(20);
    expect(count(during(`stat ${HERE}/a.txt`), 'GETATTR')).toBe(1);
  });

  it('a name that did not exist stays absent until the directory is read again', () => {
    expect(client(`cat ${HERE}/new.txt`)).toContain('No such file');
    pause(1);
    server(`echo fresh > ${SHARE}/new.txt`);
    expect(client(`cat ${HERE}/new.txt`)).toContain('No such file');
    expect(client(`ls ${HERE}`)).toContain('new.txt');
    expect(client(`cat ${HERE}/new.txt`)).toBe('fresh');
  });

  it('lookupcache=positive asks again for an absent name', () => {
    remount('lookupcache=positive');
    expect(client(`cat ${HERE}/new.txt`)).toContain('No such file');
    server(`echo fresh > ${SHARE}/new.txt`);
    expect(client(`cat ${HERE}/new.txt`)).toBe('fresh');
  });

  it('a file replaced on the server is found again under its name', () => {
    expect(size()).toBe('4');
    pause(1);
    server(`rm ${SHARE}/a.txt; echo replaced > ${SHARE}/a.txt`);
    pause(4);
    expect(client(`cat ${HERE}/a.txt`)).toBe('replaced');
  });
});

describe('a file written again keeps nothing of what it held', () => {
  it.each([
    [`echo z > ${HERE}/a.txt`, 'z\n'],
    [`: > ${HERE}/a.txt`, ''],
    [`echo q > /tmp/q; cp /tmp/q ${HERE}/a.txt`, 'q\n'],
    [`printf xy | tee ${HERE}/a.txt`, 'xy'],
    [`truncate -s 3 ${HERE}/a.txt`, 'abc'],
    [`echo z >> ${HERE}/a.txt`, 'abcdefgh\nz\n'],
  ])('%s', (action, content) => {
    client(`echo abcdefgh > ${HERE}/a.txt`);
    client(action);
    expect(server(`od -An -c ${SHARE}/a.txt`)).toBe(server(`printf '${content.replaceAll('\n', '\\n')}' > /tmp/x; od -An -c /tmp/x`));
  });

  it('O_TRUNC is a SETATTR of the size before the WRITE', () => {
    client(`echo abcdefgh > ${HERE}/a.txt`);
    const sent = during(`echo z > ${HERE}/a.txt`);
    expect(sent.indexOf('SETATTR')).toBeGreaterThanOrEqual(0);
    expect(sent.indexOf('SETATTR')).toBeLessThan(sent.indexOf('WRITE'));
  });
});

describe('what this machine does itself is seen at once', () => {
  it.each([
    [`rm ${HERE}/a.txt`, `ls ${HERE}`, 'd'],
    [`mv ${HERE}/a.txt ${HERE}/b.txt`, `cat ${HERE}/b.txt; ls ${HERE}`, 'one\nb.txt\nd'],
    [`mkdir ${HERE}/e; echo in > ${HERE}/e/f`, `cat ${HERE}/e/f`, 'in'],
    [`rm ${HERE}/a.txt; echo again > ${HERE}/a.txt`, `cat ${HERE}/a.txt`, 'again'],
    [`echo two >> ${HERE}/a.txt`, `stat -c %s ${HERE}/a.txt`, '8'],
  ])('%s', (action, question, answer) => {
    client(`ls ${HERE}; stat ${HERE}/a.txt; stat ${HERE}/b.txt; stat ${HERE}/e`);
    client(action);
    expect(client(question).trim().split(/\s+/)).toEqual(answer.split('\n'));
  });
});
