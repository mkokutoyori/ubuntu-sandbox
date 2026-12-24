/*
 * Probe — nginx, apache2 and postfix run as a root master and unprivileged workers, and every tool sees the same tree.
 *
 * Measured first: `ps` showed one process per server, `www-data /usr/sbin/nginx -g "daemon on; …"` with UID 1, and
 * `www-data /usr/sbin/apachectl start`; `/run/nginx.pid` did not exist, `ss -p` named one holder, `systemctl status` always
 * printed `Tasks: 1` and a memory figure computed from the PID. Both servers read files as a hard-coded UID 33: the `user`
 * directive, the groups of www-data and a closed parent directory decided nothing.
 *
 * Authorities: nginx 1.24.0 (src/os/unix/ngx_process_cycle.c, ngx_setproctitle.c, src/core/nginx.c); the unit files of
 * nginx-common 1.18.0-6ubuntu14 and apache2 2.4.52-1ubuntu4; httpd 2.4.52 (server/core.c, server/request.c,
 * modules/generators/mod_autoindex.c); systemd 249.11 (src/shared/bus-unit-procs.c, src/core/dbus-unit.c, src/basic/process-util.c,
 * src/core/service.c); iproute2 5.15.0 misc/ss.c; net-tools 2.10 netstat.c. The thread count of an event child is
 * ThreadsPerChild (25) + its listener + its main thread.
 *
 * Discrimination (the probe run on the commit before): 12 of the 13 cases fall. The one that passes either way is the WITNESS:
 * a unit with one process still shows one.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const pidsOf = async (name: string): Promise<number[]> => (await run(`pgrep ${name}`)).split('\n').filter(Boolean).map(Number);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('nginx', () => {
  beforeEach(async () => { await run('systemctl start nginx'); });

  it('a root master and one www-data worker per processor', async () => {
    const [master, first, second] = await pidsOf('nginx');
    expect((await run('ps -eo pid,ppid,uid,user,comm,args | grep [n]ginx')).replace(/ +/g, ' ').split('\n').map((line) => line.trim())).toEqual([
      `${master} 1 0 root nginx nginx: master process /usr/sbin/nginx -g daemon on; master_process on;`,
      `${first} ${master} 33 www-data nginx nginx: worker process`,
      `${second} ${master} 33 www-data nginx nginx: worker process`,
    ]);
    expect((await run('nproc')).trim()).toBe('2');
  });

  it('worker_processes and user decide', async () => {
    await run("sed -i -e 's/^worker_processes .*/worker_processes 3;/' -e 's/^user .*/user nobody;/' /etc/nginx/nginx.conf; systemctl reload nginx");
    expect((await run('ps -eo user,args | grep "[w]orker process"')).split('\n').map((line) => line.split(' ')[0])).toEqual(['nobody', 'nobody', 'nobody']);
    await run("sed -i 's/^user .*/user zorg;/' /etc/nginx/nginx.conf");
    expect(await run('nginx -t')).toContain('nginx: [emerg] getpwnam("zorg") failed in /etc/nginx/nginx.conf:1');
  });

  it('systemctl status shows the tree', async () => {
    const [master, first, second] = await pidsOf('nginx');
    const status = await run('systemctl status nginx | cat');
    expect(status).toContain(`   Main PID: ${master} (nginx)\n      Tasks: 3 (limit: `);
    expect(status).toContain([
      '     CGroup: /system.slice/nginx.service',
      `             ├─${master} "nginx: master process /usr/sbin/nginx -g daemon on; master_process on;"`,
      `             ├─${first} "nginx: worker process"${' ""'.repeat(27)}`,
      `             └─${second} "nginx: worker process"${' ""'.repeat(27)}`,
    ].join('\n'));
    expect(status).toContain("ExecStartPre=/usr/sbin/nginx -t -q -g daemon on; master_process on; (code=exited, status=0/SUCCESS)");
  });

  it('ss names every holder, the youngest first; netstat names the master; lsof lists all three', async () => {
    const [master, first, second] = await pidsOf('nginx');
    expect(await run("ss -ltnp 'sport = :80'")).toContain(`users:(("nginx",pid=${second},fd=3),("nginx",pid=${first},fd=3),("nginx",pid=${master},fd=3))`);
    expect(await run('netstat -ltnp')).toContain(`${master}/nginx: master process`.slice(0, 19));
    expect((await run('lsof -t -i :80')).split('\n').map(Number)).toEqual([master, first, second]);
  });

  it('the pid file, and the signals the master takes', async () => {
    const [master, first] = await pidsOf('nginx');
    expect((await run('cat /run/nginx.pid')).trim()).toBe(String(master));
    await run('kill -HUP $(cat /run/nginx.pid)');
    const reloaded = await pidsOf('nginx');
    expect(reloaded[0]).toBe(master);
    expect(reloaded).not.toContain(first);
    await run('kill -QUIT $(cat /run/nginx.pid)');
    expect(await run('systemctl is-active nginx; pgrep nginx; ls /run/nginx.pid')).toBe("inactive\nls: cannot access '/run/nginx.pid': No such file or directory");
  });

  it('a killed worker is replaced; a killed master takes its workers with it and nothing restarts', async () => {
    const [master, first, second] = await pidsOf('nginx');
    await run(`kill -9 ${second}`);
    const after = await pidsOf('nginx');
    expect(after.slice(0, 2)).toEqual([master, first]);
    expect(after).toHaveLength(3);
    await run(`kill -9 ${master}`);
    expect(await run('systemctl is-active nginx; pgrep nginx')).toBe('failed');
    expect(await run('systemctl status nginx | cat')).toContain(`   Main PID: ${master} (code=killed, signal=KILL)`);
  });

  it('the worker opens the file: its groups and the parent directories decide', async () => {
    await run('mkdir /var/www/html/p; echo secret > /var/www/html/p/f; chmod 700 /var/www/html/p');
    expect(await run("curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/p/f")).toBe('403');
    await run('chgrp www-data /var/www/html/p; chmod 750 /var/www/html/p');
    expect((await run('curl -s http://127.0.0.1/p/f')).trim()).toBe('secret');
    await run("sed -i 's/^user .*/user nobody;/' /etc/nginx/nginx.conf; systemctl reload nginx");
    expect(await run("curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/p/f")).toBe('403');
  });

  it('its unit file is the one of the package', async () => {
    const unit = await run('systemctl cat nginx');
    expect(unit).toContain('PIDFile=/run/nginx.pid\nExecStartPre=/usr/sbin/nginx -t -q -g \'daemon on; master_process on;\'\n');
    expect(unit).not.toContain('User=');
  });
});

describe('apache2 and postfix', () => {
  it('apache2: a root master, two event children of 27 threads', async () => {
    await run('systemctl start apache2');
    expect((await run('ps -eo user,nlwp,args | grep [a]pache2')).replace(/ +/g, ' ').split('\n')).toEqual([
      'root 1 /usr/sbin/apache2 -k start', 'www-data 27 /usr/sbin/apache2 -k start', 'www-data 27 /usr/sbin/apache2 -k start',
    ]);
    expect(await run('systemctl status apache2 | cat')).toContain('      Tasks: 55 (limit: ');
  });

  it('apache2 writes why it refuses a file, a directory, and a closed path', async () => {
    await run('systemctl start apache2; mkdir /var/www/html/p; echo x > /var/www/html/p/f; chmod 600 /var/www/html/p/f');
    await run('curl -s http://127.0.0.1/p/; curl -s http://127.0.0.1/p/f; chmod 700 /var/www/html/p; curl -s http://127.0.0.1/p/f');
    const lines = (await run('grep AH0[01] /var/log/apache2/error.log')).split('\n').map((line) => line.replace(/^.*?\d{4}\] /, '').replace(/pid \d+:tid \d+/, 'pid').replace(/\[client [^\]]*\]/, '[client]'));
    expect(lines).toEqual([
      expect.stringMatching(/^\[autoindex:error\] \[pid\] \[client\] AH01276: Cannot serve directory \/var\/www\/html\/p\/: No matching DirectoryIndex \(index\.html/),
      '[core:error] [pid] (13)Permission denied: [client] AH00132: file permissions deny server access: /var/www/html/p/f',
      "[core:error] [pid] (13)Permission denied: [client] AH00035: access to /p/f denied (filesystem path '/var/www/html/p/f') because search permissions are missing on a component of the path",
    ]);
  });

  it('postfix: master, pickup and qmgr', async () => {
    await run('systemctl start postfix');
    expect((await run('ps -eo user,args | grep -E "[m]aster -w|[p]ickup|[q]mgr"')).replace(/ +/g, ' ').split('\n')).toEqual([
      'root /usr/lib/postfix/sbin/master -w', 'postfix pickup -l -t unix -u -c', 'postfix qmgr -l -t unix -u',
    ]);
  });
});

describe('the limit and the witness', () => {
  it('Tasks limit is 15 % of kernel.threads-max, and systemctl show says the same', async () => {
    await run('sysctl -w kernel.threads-max=10000');
    expect(await run('systemctl show ssh -p TasksMax')).toBe('TasksMax=1500');
    expect(await run('systemctl status ssh | cat')).toContain('Tasks: 1 (limit: 1500)');
  });

  it('WITNESS: a unit with one process still shows one', async () => {
    const pid = (await run('systemctl show cron -p MainPID')).split('=')[1];
    expect(await run('systemctl status cron | cat')).toContain(`     CGroup: /system.slice/cron.service\n             └─${pid} /usr/sbin/cron -f`);
  });
});
