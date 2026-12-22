/**
 * `sed -i` edits through a temporary file that it renames over the input, as GNU sed 4.8 does (sed/execute.c open_next_file and
 * closedown, sed/utils.c ck_mkstemp and ck_rename, tag v4.8 from ftp.gnu.org): the temporary `sedXXXXXX` is created 0600 in the
 * directory of the file (`.` for a bare name), it takes the owner and group of the input when the caller may give them (root; a member
 * of the group keeps the group), its mode and ACL, then the input is renamed to the backup and the temporary renamed over the input.
 * The simulator wrote the input in place: root could not edit another user's file in /tmp (protected_regular refused the write and sed
 * answered rc=0), a user could edit a writable file in a directory they cannot write, a symlink stayed a symlink, `--follow-symlinks`
 * was accepted and ignored, the backup was a copy, a `*` in the suffix stood for the base name, an unreadable file was read, a directory
 * was "No such file or directory", and nothing was refused in GNU's words.
 *
 * Expected texts measured on the GNU sed 4.9 of this container (same open_next_file/closedown code as 4.8) with `setpriv` for the
 * unprivileged cases, and on a tmpfs of 8 KiB for ENOSPC: `couldn't open temporary file ro/sedgAQMOx: Permission denied` (rc 4),
 * `cannot rename st/sedlfQ1NZ: Operation not permitted` after a refused rename into a sticky directory, `cannot rename st/p: Operation
 * not permitted` for the backup, `cannot rename d/f: No such file or directory` for `--in-place=bak_*` without a `bak_d` directory,
 * `couldn't edit /dev/null: not a regular file`, `couldn't write 236 items to ./sedsfk9Jx: No space left on device` (stdio buffer of
 * 4096 bytes: the write that fills the first block beyond the free space fails), `can't read secret: Permission denied` (rc 2),
 * `read error on dd2: Is a directory` (rc 4), `couldn't open file nodir/out: No such file or directory` for `w`. Two texts follow the 4.8
 * source rather than 4.9: a dangling link under --follow-symlinks is `cannot stat nowhere: …` (4.9 says `couldn't readlink`), and the
 * final flush that fails on a full disk names the temporary file (4.9 prints `<unknown>`). A symlink loop hangs 4.8; the simulator
 * stops with 4.9's `couldn't follow symlink la: Too many levels of symbolic links`.
 *
 * Measured before the fix (git stash on src/network): 22 of the 28 cases fail. Pass either way: the missing operand followed by a
 * regular one and `-i` without a suffix leaving no stray file (witnesses: the lab edits files), --follow-symlinks on one link and on a
 * relative chain (the in-place write followed links), the setuid mode kept by root (the in-place write kept the inode), and mv over
 * one's own file in a sticky directory (witness of the refusal next to it).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

type Run = (user: string, command: string) => Promise<string>;
interface Volume { setCapacityBytes(bytes: number): void; usedBytes(): number }

let volume: Volume;

async function lab(): Promise<Run> {
  const pc = new LinuxPC('linux-pc', 'P');
  pc.powerOn();
  const machine = pc as unknown as { executor: { vfs: Volume; runAsUser<T>(user: string, run: () => Promise<T>): Promise<T> } };
  volume = machine.executor.vfs;
  const as: Run = async (user, command) => String(await machine.executor.runAsUser(user, () => pc.executeCommand(command))).trim();
  await as('root', 'useradd -m alice; useradd -m bob; mkdir -p /srv/ro /srv/open /tmp/w; chmod 777 /srv/open /tmp/w');
  return as;
}

function linesGrowingFrom100(count: number): string {
  return Array.from({ length: count }, (_, index) => 'b'.repeat(100 + index)).join('\\n');
}

const TEMPORARY = '[A-Za-z0-9]{6}';

describe('sed -i through a renamed temporary file', () => {
  it('WITNESS — a missing operand is reported and the next file is still edited', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; printf "x\\n" > ok; sed -i s/x/y/ missing ok 2>&1; echo rc=$?; cat ok'))
      .toBe("sed: can't read missing: No such file or directory\nrc=2\ny");
  });

  it('root edits another user\'s file in /tmp: new inode, owner, group and mode kept', async () => {
    const as = await lab();
    await as('alice', 'printf "x\\n" > /tmp/g; chmod 640 /tmp/g');
    const before = await as('root', 'stat -c %i /tmp/g');
    expect(await as('root', 'sed -i s/x/y/ /tmp/g 2>&1; echo rc=$?; cat /tmp/g; stat -c "%U %G %a" /tmp/g'))
      .toBe('rc=0\ny\nalice alice 640');
    expect(await as('root', 'stat -c %i /tmp/g')).not.toBe(before);
  });

  it('a user cannot edit a writable file in a directory they cannot write', async () => {
    const as = await lab();
    await as('root', 'printf "x\\n" > /srv/ro/h; chmod 666 /srv/ro/h');
    const out = await as('bob', 'sed -i s/x/y/ /srv/ro/h 2>&1; echo rc=$?; cat /srv/ro/h');
    expect(out).toMatch(new RegExp(`^sed: couldn't open temporary file /srv/ro/sed${TEMPORARY}: Permission denied\\nrc=4\\nx$`));
  });

  it('a bare name puts the temporary file in ./', async () => {
    const as = await lab();
    await as('root', 'printf "x\\n" > /srv/ro/h; chmod 666 /srv/ro/h');
    expect(await as('bob', 'cd /srv/ro; sed -i s/x/y/ h 2>&1'))
      .toMatch(new RegExp(`^sed: couldn't open temporary file \\./sed${TEMPORARY}: Permission denied$`));
  });

  it('a user editing a group-writable file of another becomes its owner and keeps the mode', async () => {
    const as = await lab();
    await as('alice', 'printf "x\\n" > /srv/open/k; chmod 664 /srv/open/k');
    expect(await as('bob', 'sed -i s/x/y/ /srv/open/k 2>&1; echo rc=$?; cat /srv/open/k; stat -c "%U %G %a" /srv/open/k'))
      .toBe('rc=0\ny\nbob bob 664');
  });

  it('a member of the file\'s group keeps the group', async () => {
    const as = await lab();
    await as('root', 'usermod -aG alice bob');
    await as('alice', 'printf "x\\n" > /srv/open/k2; chmod 664 /srv/open/k2');
    expect(await as('bob', 'sed -i s/x/y/ /srv/open/k2; stat -c "%U %G" /srv/open/k2')).toBe('bob alice');
  });

  it('the rename over another user\'s file in a sticky directory is refused', async () => {
    const as = await lab();
    await as('alice', 'printf "x\\n" > /tmp/m; chmod 666 /tmp/m');
    const out = await as('bob', 'sed -i s/x/y/ /tmp/m 2>&1; echo rc=$?; cat /tmp/m; ls /tmp | grep -c "^sed"');
    expect(out).toMatch(new RegExp(`^sed: cannot rename /tmp/sed${TEMPORARY}: Operation not permitted\\nrc=4\\nx\\n0$`));
  });

  it('the backup rename of another user\'s file in a sticky directory is refused', async () => {
    const as = await lab();
    await as('alice', 'printf "x\\n" > /tmp/p; chmod 666 /tmp/p');
    expect(await as('bob', 'sed -i.bak s/x/y/ /tmp/p 2>&1; echo rc=$?; cat /tmp/p; ls /tmp/p.bak 2>&1'))
      .toBe("sed: cannot rename /tmp/p: Operation not permitted\nrc=4\nx\nls: cannot access '/tmp/p.bak': No such file or directory");
  });

  it('the backup is the original inode, renamed', async () => {
    const as = await lab();
    await as('root', 'printf "x\\n" > /tmp/w/b');
    const before = await as('root', 'stat -c %i /tmp/w/b');
    await as('root', 'sed -i.bak s/x/y/ /tmp/w/b');
    expect(await as('root', 'stat -c %i /tmp/w/b.bak; cat /tmp/w/b /tmp/w/b.bak')).toBe(`${before}\ny\nx`);
  });

  it('WITNESS — -i without a suffix leaves no stray file', async () => {
    const as = await lab();
    await as('root', 'printf "x\\n" > /tmp/w/n');
    expect(await as('root', 'cd /tmp/w; sed -i s/x/y/ n; ls')).toBe('n');
  });

  it('a symlink is replaced by a regular file, its target left alone', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; printf "x\\n" > tgt; ln -s tgt lnk; sed -i s/x/y/ lnk; stat -c %F lnk; cat lnk tgt'))
      .toBe('regular file\ny\nx');
  });

  it('WITNESS — --follow-symlinks edits the target and keeps the link', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; printf "x\\n" > tgt; ln -s tgt lnk; sed -i --follow-symlinks s/x/y/ lnk; stat -c %F lnk; cat tgt'))
      .toBe('symbolic link\ny');
  });

  it('--follow-symlinks resolves a relative chain from the link\'s directory', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; mkdir sub; printf "x\\n" > sub/t2; ln -s t2 sub/l2; ln -s sub/l2 l1; sed -i --follow-symlinks s/x/y/ l1; stat -c %F l1 sub/l2; cat sub/t2'))
      .toBe('symbolic link\nsymbolic link\ny');
  });

  it('--follow-symlinks on a dangling link panics', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; ln -s nowhere dang; sed -i --follow-symlinks s/x/y/ dang 2>&1; echo rc=$?'))
      .toBe('sed: cannot stat nowhere: No such file or directory\nrc=4');
  });

  it('--follow-symlinks on a loop stops', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; ln -s la lb; ln -s lb la; sed -i --follow-symlinks s/x/y/ la 2>&1; echo rc=$?'))
      .toBe("sed: couldn't follow symlink la: Too many levels of symbolic links\nrc=4");
  });

  it('a device or a directory is not a regular file, and the panic stops the later files', async () => {
    const as = await lab();
    expect(await as('root', 'sed -i s/x/y/ /dev/null 2>&1; echo rc=$?')).toBe("sed: couldn't edit /dev/null: not a regular file\nrc=4");
    expect(await as('root', 'cd /tmp/w; printf "x\\n" > a1; printf "x\\n" > a2; mkdir dd; sed -i s/x/y/ a1 dd a2 2>&1; echo rc=$?; cat a1 a2'))
      .toBe("sed: couldn't edit dd: not a regular file\nrc=4\ny\nx");
  });

  it('WITNESS — root keeps a setuid mode', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; printf "x\\n" > su; chmod 4755 su; sed -i s/x/y/ su; stat -c %a su')).toBe('4755');
  });

  it('a full disk fails the write that fills the first stdio block beyond the free space', async () => {
    const as = await lab();
    await as('root', `cd /tmp/w; printf "${linesGrowingFrom100(60)}\\n" > f`);
    volume.setCapacityBytes(volume.usedBytes());
    const out = await as('root', 'cd /tmp/w; sed -i s/b/bb/g f 2>&1; echo rc=$?; wc -c < f; ls | grep -c "^sed"');
    expect(out).toMatch(new RegExp(`^sed: couldn't write 236 items to \\./sed${TEMPORARY}: No space left on device\\nrc=4\\n7830\\n0$`));
  });

  it('a full disk met only at the final flush names the temporary file', async () => {
    const as = await lab();
    await as('root', `cd /tmp/w; printf "${linesGrowingFrom100(25)}\\n" > f`);
    volume.setCapacityBytes(volume.usedBytes() + 4096);
    const out = await as('root', 'cd /tmp/w; sed -i s/b/bb/g f 2>&1; echo rc=$?');
    expect(out).toMatch(new RegExp(`^sed: couldn't flush \\./sed${TEMPORARY}: No space left on device\\nrc=4$`));
  });

  it('no inode left: the temporary file cannot be created', async () => {
    const as = await lab();
    await as('root', 'cd /tmp/w; printf "x\\n" > g');
    const vfs = volume as unknown as { setInodeCapacity(count: number): void; usedInodes(): number };
    vfs.setInodeCapacity(vfs.usedInodes());
    expect(await as('root', 'cd /tmp/w; sed -i s/x/y/ g 2>&1; echo rc=$?'))
      .toMatch(new RegExp(`^sed: couldn't open temporary file \\./sed${TEMPORARY}: No space left on device\\nrc=4$`));
  });

  it('a * in the suffix stands for the whole operand', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; mkdir d; printf "alpha\\nbeta\\n" > d/f; sed --in-place="bak_*" s/beta/B/ d/f 2>&1; echo rc=$?; cat d/f'))
      .toBe('sed: cannot rename d/f: No such file or directory\nrc=4\nalpha\nbeta');
    expect(await as('root', 'cd /tmp/w; mkdir bak_d; sed --in-place="bak_*" s/beta/B/ d/f; cat bak_d/f d/f'))
      .toBe('alpha\nbeta\nalpha\nB');
  });

  it('an unreadable file is refused to a user, with or without -i', async () => {
    const as = await lab();
    await as('alice', 'printf "x\\n" > /tmp/w/secret; chmod 600 /tmp/w/secret; printf "x\\n" > /tmp/w/two');
    expect(await as('bob', 'cd /tmp/w; sed -n p secret two 2>&1; echo rc=$?')).toBe("sed: can't read secret: Permission denied\nx\nrc=2");
    expect(await as('bob', 'cd /tmp/w; sed -i s/x/y/ secret 2>&1; echo rc=$?')).toBe("sed: can't read secret: Permission denied\nrc=2");
    expect(await as('bob', 'cd /tmp/w; sed -f secret two 2>&1; echo rc=$?')).toBe("sed: couldn't open file secret: Permission denied\nrc=4");
  });

  it('r of an unreadable file is ignored', async () => {
    const as = await lab();
    await as('alice', 'printf "s\\n" > /tmp/w/secret; chmod 600 /tmp/w/secret; printf "x\\n" > /tmp/w/two');
    expect(await as('bob', 'cd /tmp/w; sed "r secret" two 2>&1; echo rc=$?')).toBe('x\nrc=0');
  });

  it('a directory operand is a read error without -i', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; mkdir dd2; printf "x\\n" > two; sed -n p dd2 two 2>&1; echo rc=$?'))
      .toBe('sed: read error on dd2: Is a directory\nrc=4');
  });

  it('a w file that cannot be opened stops sed before any output', async () => {
    const as = await lab();
    expect(await as('root', 'cd /tmp/w; printf "x\\n" > two; mkdir dd3; sed "w nodir/out" two 2>&1; echo rc=$?; sed "w dd3" two 2>&1; echo rc=$?'))
      .toBe("sed: couldn't open file nodir/out: No such file or directory\nrc=4\nsed: couldn't open file dd3: Is a directory\nrc=4");
  });

  it('WITNESS — mv over one\'s own file in a sticky directory passes', async () => {
    const as = await lab();
    expect(await as('bob', 'printf "n\\n" > /tmp/mine; printf "o\\n" > /tmp/own; mv /tmp/mine /tmp/own; echo rc=$?; cat /tmp/own')).toBe('rc=0\nn');
  });

  it('mv over another user\'s file in a sticky directory is refused', async () => {
    const as = await lab();
    await as('alice', 'printf "v\\n" > /tmp/victim; chmod 666 /tmp/victim');
    expect(await as('bob', 'printf "n\\n" > /tmp/mine; mv /tmp/mine /tmp/victim 2>&1; echo rc=$?'))
      .toBe("mv: cannot move '/tmp/mine' to '/tmp/victim': Operation not permitted\nrc=1");
  });

  it('mktemp names the reason of a failure', async () => {
    const as = await lab();
    expect(await as('bob', 'mktemp /etc/tmp.XXXXXX 2>&1; echo rc=$?; mktemp -d /etc/tmp.XXXXXX 2>&1'))
      .toBe("mktemp: failed to create file via template '/etc/tmp.XXXXXX': Permission denied\nrc=1\nmktemp: failed to create directory via template '/etc/tmp.XXXXXX': Permission denied");
  });
});
