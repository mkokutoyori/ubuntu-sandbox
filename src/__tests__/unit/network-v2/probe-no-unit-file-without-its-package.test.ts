/**
 * A unit file belongs to an installed package, or was put in
 * /etc/systemd/system by the administrator.
 *
 * Measured before, on a server: mysql.service and postgresql.service were in
 * /lib/systemd/system while dpkg knew neither package, and the units of
 * software installed by hand (prometheus, alertmanager, node_exporter,
 * otelcol, envoy, telnet, oracle-ohasd) sat in the directory of the packages.
 *
 * Authority: the .debs mysql-server, mysql-server-8.0, mysql-server-core-8.0
 * 8.0.28-0ubuntu4 and postgresql 14+238, postgresql-14 14.2-1ubuntu1,
 * postgresql-common 238 of jammy (units, conffiles, init scripts, accounts of
 * the maintainer scripts); systemd.unit(5) for the two directories.
 *
 * Left: bind9's named.service is still in the image (see TODO, "[apt]"); the unit of the Oracle listener comes
 * with the Oracle installation, which no package holds.
 *
 * Discrimination (worktree of the parent commit): 6 of the 7 cases fall. The
 * witness, ssh.service owned by openssh-server and running, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');

beforeEach(() => {
  server = new LinuxServer('linux-server', 'srv', 0, 0);
});

describe('unit files and packages', () => {
  it('every unit of /lib/systemd/system has an owner, named aside', async () => {
    const orphans = await run('for f in /lib/systemd/system/*.service; do [ -L "$f" ] || dpkg -S "$f" > /dev/null 2>&1 || basename "$f"; done');
    expect(orphans.split('\n').filter((unit) => unit !== '')).toEqual(['named.service', 'oracle-listener-ORCL.service']);
  });

  it('software installed by hand has its unit in /etc/systemd/system', async () => {
    for (const unit of ['prometheus', 'alertmanager', 'node_exporter', 'otelcol', 'envoy', 'telnet', 'oracle-ohasd']) {
      expect(await run(`systemctl show -p FragmentPath --value ${unit}`)).toBe(`/etc/systemd/system/${unit}.service`);
    }
    expect(await run('systemctl is-active oracle-ohasd')).toBe('active');
  });

  it('a package that is not installed has no unit', async () => {
    expect(await run('systemctl status mysql')).toBe('Unit mysql.service could not be found.');
    expect(await run('dpkg -l | grep -cE "mysql|postgres"')).toBe('0');
  });

  it('a service of an installed package runs', async () => {
    expect(await run('dpkg -S /lib/systemd/system/ssh.service')).toBe('openssh-server: /lib/systemd/system/ssh.service');
    expect(await run('systemctl is-active ssh')).toBe('active');
  });
});

describe('the database servers of jammy', () => {
  it('apt install mysql-server brings the server, its unit, its account and its directories', async () => {
    expect(await run('apt install -y mysql-server')).toContain('mysql-server mysql-server-8.0 mysql-server-core-8.0');
    expect(await run('systemctl is-active mysql; systemctl is-enabled mysql')).toBe('active\nenabled');
    expect(await run('getent passwd mysql')).toMatch(/^mysql:x:\d+:\d+:MySQL Server,,,:\/nonexistent:\/bin\/false$/);
    expect(await run('stat -c "%U:%G %a" /var/lib/mysql /var/log/mysql')).toBe('mysql:mysql 700\nmysql:adm 750');
    expect(await run('readlink -f /etc/mysql/my.cnf')).toBe('/etc/mysql/mysql.cnf');
    expect(await run('dpkg -S /usr/sbin/mysqld')).toBe('mysql-server-core-8.0: /usr/sbin/mysqld');
  });

  it('apt install postgresql brings the unit of postgresql-common, which only gathers the clusters', async () => {
    await run('apt install -y postgresql');
    expect(await run('systemctl status postgresql | sed -n 3p')).toMatch(/Active: active \(exited\)/);
    expect(await run('dpkg -S /lib/systemd/system/postgresql.service')).toBe('postgresql-common: /lib/systemd/system/postgresql.service');
    expect(await run('getent passwd postgres')).toMatch(/:PostgreSQL administrator,,,:\/var\/lib\/postgresql:\/bin\/bash$/);
  });

  it('a purge takes the unit and the data away', async () => {
    await run('apt install -y mysql-server; apt purge -y mysql-server-8.0');
    expect(await run('systemctl status mysql')).toBe('Unit mysql.service could not be found.');
    expect(await run('ls -d /var/lib/mysql')).toContain('No such file or directory');
  });
});
