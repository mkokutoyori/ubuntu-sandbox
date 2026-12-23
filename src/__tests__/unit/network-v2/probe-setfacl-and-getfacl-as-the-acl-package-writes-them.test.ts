/*
 * Probe — setfacl and getfacl are the tools of the acl package, and the kernel rules behind them decide.
 *
 * Measured first: `setfacl -m u:bob:rwx,g:veto:r f` was refused, `-b`, `-k`, `--set`, `-R`, `-n` and `m::` did not exist,
 * `-d -m u:bob:rx dir` opened the directory itself instead of its future files, the mask was always written rwx and never
 * applied, `chmod g=r` did not touch it, and `ls -l` showed no `+`.
 *
 * Authority: acl 2.3.1, the version of jammy (tools/setfacl.c, do_set.c, parse.c, getfacl.c, libacl/__acl_to_any_text.c,
 * acl_check.c, acl_calc_mask.c); acl(5), ACCESS CHECK ALGORITHM and OBJECT CREATION AND DEFAULT ACLs.
 *
 * Discrimination (the probe run on commit 979d9b7a7): 8 of the 9 cases fall. The one that passes either way is the WITNESS:
 * a single named user was already let in.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const acl = (path: string): Promise<string> => run(`getfacl -cp ${path} | sed '/^$/d'`);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await run('useradd -m ana; useradd -m eve; groupadd veto; usermod -aG veto eve; cd /srv; echo secret > f; chmod 640 f');
});

describe('access lists', () => {
  it('WITNESS: a named user reads the file', async () => {
    await run('setfacl -m u:ana:r /srv/f');
    expect(await run("su ana -c 'cat /srv/f'")).toBe('secret');
  });

  it('several entries in one list, the mask computed from them', async () => {
    expect(await run('setfacl -m u:ana:rw,g:veto:r /srv/f')).toBe('');
    expect(await acl('/srv/f')).toBe('user::rw-\nuser:ana:rw-\ngroup::r--\ngroup:veto:r--\nmask::rw-\nother::---');
    expect(await run('ls -l /srv/f')).toMatch(/^-rw-rw----\+ 1 root root /);
  });

  it('the mask limits everyone but the owner and the others, and chmod moves it', async () => {
    await run('setfacl -m u:ana:rw,g:veto:r /srv/f; chmod g= /srv/f');
    expect(await acl('/srv/f')).toContain('user:ana:rw-\t#effective:---');
    expect(await run("su ana -c 'cat /srv/f'")).toBe('cat: /srv/f: Permission denied');
    await run('setfacl -m m::r /srv/f');
    expect(await run("su eve -c 'cat /srv/f'")).toBe('secret');
  });

  it('-x, -b and --set', async () => {
    await run('setfacl -m u:ana:rw,g:veto:r /srv/f; setfacl -x u:ana /srv/f');
    expect(await acl('/srv/f')).toBe('user::rw-\ngroup::r--\ngroup:veto:r--\nmask::r--\nother::---');
    await run('setfacl --set u::r,g::-,o::-,u:eve:r /srv/f');
    expect(await acl('/srv/f')).toBe('user::r--\nuser:eve:r--\ngroup::---\nmask::r--\nother::---');
    await run('setfacl -b /srv/f');
    expect(await acl('/srv/f')).toBe('user::r--\ngroup::---\nother::---');
    expect(await run('ls -l /srv/f')).toMatch(/^-r-------- /);
  });

  it('a default list is for the files to come, not for the directory', async () => {
    await run('mkdir -m 750 /srv/d; setfacl -d -m u:ana:rwx /srv/d');
    expect(await run("su ana -c 'ls /srv/d'")).toMatch(/Permission denied/);
    await run('touch /srv/d/n; mkdir /srv/d/s');
    expect(await acl('/srv/d/n')).toBe('user::rw-\nuser:ana:rwx\t#effective:rw-\ngroup::r-x\t#effective:r--\nmask::rw-\nother::---');
    expect(await acl('/srv/d/s')).toContain('default:user:ana:rwx');
    await run('setfacl -k /srv/d');
    expect(await acl('/srv/d')).toBe('user::rwx\ngroup::r-x\nother::---');
  });

  it('-R saves a tree and --restore puts it back', async () => {
    await run('mkdir -p /srv/t/a; touch /srv/t/a/x; setfacl -Rm u:ana:rX /srv/t; getfacl -R /srv/t > /root/sauve 2>/dev/null');
    const before = await run('getfacl -Rp /srv/t');
    expect(before).toContain('user:ana:r-x');
    await run('setfacl -Rb /srv/t; cd /; setfacl --restore=/root/sauve');
    expect(await run('getfacl -Rp /srv/t')).toBe(before);
  });

  it('the header names the file without its slash and says so', async () => {
    expect(await run('getfacl /srv/f')).toMatch(/^getfacl: Removing leading '\/' from absolute path names\n# file: srv\/f\n# owner: root\n# group: root\n/);
    expect(await run('getfacl /srv/f 2>/dev/null')).toMatch(/^# file/);
  });

  it('refusals carry the words of the tool', async () => {
    expect(await run('setfacl -m u:personne:r /srv/f; echo $?')).toBe('setfacl: Option -m: Invalid argument near character 3\n2');
    expect(await run('setfacl -m u:ana /srv/f')).toMatch(/^setfacl: Option -m incomplete/);
    expect(await run('setfacl -d -m u:ana:r /srv/f')).toMatch(/^setfacl: \/srv\/f: Only directories can have default ACLs/);
    expect(await run('setfacl -x u:: /srv/f')).toMatch(/Malformed access ACL `group::r--,other::---': Missing or wrong entry at entry 1/);
    expect(await run("su ana -c 'setfacl -m u:ana:r /srv/f'")).toMatch(/^setfacl: \/srv\/f: Operation not permitted/);
  });

  it('cp -p carries the list, cp does not', async () => {
    await run('setfacl -m u:ana:r /srv/f; cp -p /srv/f /srv/g; cp /srv/f /srv/h');
    expect(await acl('/srv/g')).toContain('user:ana:r--');
    expect(await acl('/srv/h')).not.toContain('ana');
  });
});
