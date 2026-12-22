/*
 * tar, gzip, zip and unzip read, wrote and replaced files whatever their mode and their chattr attributes: any
 * account could archive /etc/shadow, extract over /etc, and `tar x` silently replaced an append-only file.
 * The expected texts and exit statuses were captured from the real GNU tar 1.35, gzip 1.12, Zip 3.0 and UnZip 6.00
 * of the dev container, running each line as uid 65534 (or as root where stated) over the same tree. The simulator
 * walks directories in name order, so the captured lines are sorted before comparison.
 *
 * Measured against the commit before (e986026e2, in a worktree): 13 of the 15 cases fall.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

let pc: LinuxPC;
const TREE = [
  'mkdir -p /srv/a/shut /srv/w; cd /srv',
  'echo x > a/ok; echo s > a/secret; echo h > a/shut/in; chmod 600 a/secret; chmod 700 a/shut; chmod 777 w',
  'tar cf p.tar a/ok; tar cf all.tar a/ok a/secret; mkdir -p s/d; echo a > s/d/a; echo b > s/d/b; ln -s a s/d/l; tar cf t.tar -C s d',
  'mkdir q z; echo x > z/n1; mkdir z/d; echo y > z/d/n2; cd z; zip -r ../q.zip n1 d/n2 > /dev/null',
].join('\n');

const asNobody = (line: string): string => `cd /srv; sudo -u nobody ${line} 2>&1; echo rc=$?`;
const sorted = (text: string): string[] => text.trimEnd().split('\n').sort();

beforeAll(async () => {
  pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  pc.powerOn();
  await pc.executeCommand('sudo -i');
  await pc.executeCommand(TREE);
});

describe('tar creates only from what the caller may read', () => {
  it('skips a closed file and a closed directory, and says so', async () => {
    expect(sorted(await pc.executeCommand(asNobody('tar cf w/t.tar a')))).toEqual(sorted(
      'tar: a/secret: Cannot open: Permission denied\ntar: a/shut: Cannot open: Permission denied\ntar: Exiting with failure status due to previous errors\nrc=2'));
    expect(await pc.executeCommand('tar tf /srv/w/t.tar')).toBe('a/\na/ok');
  });
  it('does not even see a file behind a closed directory', async () => {
    expect(await pc.executeCommand(asNobody('tar cf w/u.tar -C a/shut in'))).toContain('tar: in: Cannot stat: Permission denied\ntar: Exiting');
  });
  it('refuses an archive it may not write, or may not read', async () => {
    expect((await pc.executeCommand(asNobody('tar cf n.tar a/ok'))).trimEnd()).toBe('tar: n.tar: Cannot open: Permission denied\ntar: Error is not recoverable: exiting now\nrc=2');
    await pc.executeCommand('chmod 600 /srv/p.tar');
    expect((await pc.executeCommand(asNobody('tar tf p.tar'))).trimEnd()).toBe('tar: p.tar: Cannot open: Permission denied\ntar: Error is not recoverable: exiting now\nrc=2');
    expect((await pc.executeCommand(asNobody('tar xzf p.tar'))).trimEnd()).toBe('tar (child): p.tar: Cannot open: Permission denied\ntar (child): Error is not recoverable: exiting now\ntar: Child returned status 2\ntar: Error is not recoverable: exiting now\nrc=2');
  });
  it('witness: root archives the closed file', async () => {
    expect(await pc.executeCommand('cd /srv; tar tf all.tar')).toBe('a/ok\na/secret');
  });
  it('keeps the errors out of the archive written on standard output', async () => {
    expect((await pc.executeCommand('cd /srv; sudo -u nobody tar cf - a 2> /dev/null | tar tf -')).trimEnd()).toBe('a/\na/ok');
  });
});

describe('tar extracts only where the caller may write', () => {
  it('an append-only file survives, and the rest is restored', async () => {
    await pc.executeCommand('cd /srv; mkdir -p r/d; echo old > r/d/a; chattr +a r/d/a');
    expect((await pc.executeCommand('cd /srv; tar xf t.tar -C r 2>&1; echo rc=$?; cat r/d/a r/d/b')).trimEnd())
      .toBe('tar: d/a: Cannot open: File exists\ntar: Exiting with failure status due to previous errors\nrc=2\nold\nb');
    expect(await pc.executeCommand('cd /srv; tar xf t.tar -C r --overwrite 2>&1')).toContain('tar: d/a: Cannot open: Operation not permitted');
  });
  it('an immutable directory receives nothing', async () => {
    await pc.executeCommand('cd /srv; mkdir -p i/d; chattr +i i/d');
    expect(sorted(await pc.executeCommand('cd /srv; tar xf t.tar -C i 2>&1; echo rc=$?'))).toEqual(sorted(
      "tar: d/b: Cannot open: Operation not permitted\ntar: d/l: Cannot create symlink to 'a': Operation not permitted\ntar: d/a: Cannot open: Operation not permitted\ntar: d: Cannot utime: Operation not permitted\ntar: d: Cannot change ownership to uid 0, gid 0: Operation not permitted\ntar: Exiting with failure status due to previous errors\nrc=2"));
  });
  it('an ordinary account cannot replace the files of root', async () => {
    await pc.executeCommand('cd /srv; mkdir k; tar xf t.tar -C k');
    expect(sorted(await pc.executeCommand(asNobody('tar xf t.tar -C k')))).toEqual(sorted(
      "tar: d/b: Cannot open: File exists\ntar: d/l: Cannot create symlink to 'a': File exists\ntar: d/a: Cannot open: File exists\ntar: d: Cannot utime: Operation not permitted\ntar: Exiting with failure status due to previous errors\nrc=2"));
  });
  it('an ordinary account cannot create in a directory of root', async () => {
    expect(sorted(await pc.executeCommand(asNobody('tar xf t.tar -C q')))).toEqual(sorted(
      "tar: d: Cannot mkdir: Permission denied\ntar: d: Cannot mkdir: Permission denied\ntar: d/b: Cannot open: No such file or directory\ntar: d: Cannot mkdir: Permission denied\ntar: d/l: Cannot create symlink to 'a': No such file or directory\ntar: d: Cannot mkdir: Permission denied\ntar: d/a: Cannot open: No such file or directory\ntar: Exiting with failure status due to previous errors\nrc=2"));
  });
  it('a directory of another owner keeps its mode', async () => {
    await pc.executeCommand('cd /srv; mkdir -p v/d; chmod 777 v v/d');
    expect((await pc.executeCommand(asNobody('tar xf t.tar -C v'))).trimEnd()).toBe(
      'tar: d: Cannot utime: Operation not permitted\ntar: d: Cannot change mode to rwxr-xr-x: Operation not permitted\ntar: Exiting with failure status due to previous errors\nrc=2');
    expect(await pc.executeCommand('stat -c "%U" /srv/v/d/a')).toBe('nobody');
  });
  it('witness: an account extracts at home', async () => {
    expect((await pc.executeCommand(asNobody('tar xf t.tar -C w; ls w/d'))).trimEnd()).toBe('a  b  l\nrc=0');
  });
});

describe('gzip, zip and unzip', () => {
  it('gzip stops at the first refused open', async () => {
    expect((await pc.executeCommand(asNobody('gzip a/secret'))).trimEnd()).toBe('gzip: a/secret: Permission denied\nrc=1');
    expect((await pc.executeCommand(asNobody('gzip -c a/secret'))).trimEnd()).toBe('gzip: a/secret: Permission denied\nrc=1');
    expect((await pc.executeCommand(asNobody('gzip a/ok'))).trimEnd()).toBe('gzip: a/ok.gz: Permission denied\nrc=1');
  });
  it('gunzip leaves an immutable archive in place', async () => {
    await pc.executeCommand('cd /srv; gzip -k a/ok; chattr +i a/ok.gz');
    expect((await pc.executeCommand('cd /srv; gunzip -f a/ok.gz 2>&1; echo rc=$?')).trimEnd()).toBe('gzip: a/ok.gz: Operation not permitted\nrc=2');
    await pc.executeCommand('chattr -i /srv/a/ok.gz; rm /srv/a/ok.gz');
  });
  it('zip leaves the closed file out', async () => {
    const said = await pc.executeCommand(asNobody('zip -r w/z.zip a'));
    expect(said).toContain('  adding: a/secret\nzip warning: Permission denied\n\tzip warning: could not open for reading: a/secret\n');
    expect(said).toContain('\n\nzip warning: Not all files were readable\n  files/entries read:  3 (2 bytes)  skipped:  1 (2 bytes)\n');
    expect(said.trimEnd()).toMatch(/rc=18$/);
    expect((await pc.executeCommand(asNobody('zip z.zip a/ok'))).trimEnd()).toBe('zip I/O error: Permission denied\nzip error: Could not create output file (z.zip)\nrc=15');
  });
  it('unzip names what it could not create', async () => {
    expect((await pc.executeCommand(asNobody('unzip q.zip -d q'))).trimEnd()).toBe(
      'Archive:  q.zip\nerror:  cannot create q/n1\n        Permission denied\ncheckdir error:  cannot create q/d\n                 Permission denied\n                 unable to process d/n2.\nrc=50');
  });
});
