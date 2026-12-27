import { it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
it('x', async () => {
  let t = performance.now(); const mark = (l: string) => { console.log(l, (performance.now() - t).toFixed(1)); t = performance.now(); };
  const s = new LinuxServer('linux-server', 'S') as any; mark('new'); const vfs = s.executor.vfs;
  vfs.exists('/usr/share/zoneinfo/Etc/UTC'); mark('materialize');
  const n = vfs.find('/', {}).length; mark(`find ${n}`);
  await s.executeCommand('ls -lR /usr/share/zoneinfo > /dev/null'); mark('ls -lR');
  await s.executeCommand('ls -lR /usr/share/zoneinfo > /dev/null'); mark('ls -lR 2');
  for (const c of ['date', 'ls -l /etc/localtime; cat /etc/timezone', 'ls -l /usr/share/zoneinfo | head -5; ls -l /usr/share/zoneinfo/Europe/Paris /usr/share/zoneinfo/UTC', 'ln -sf /usr/share/zoneinfo/Europe/Paris /etc/localtime; date; cat /etc/timezone; timedatectl', 'rm /etc/localtime; date; timedatectl | grep zone', 'cp /usr/share/zoneinfo/America/New_York /etc/localtime; date; date -d "2026-07-01 12:00 UTC"; timedatectl | grep zone', 'TZ=right/Europe/Paris date; TZ=:/usr/share/zoneinfo/Asia/Tokyo date; TZ=posix/Asia/Tokyo date; TZ=Nowhere date', 'timedatectl set-timezone Asia/Tokyo; ls -l /etc/localtime; cat /etc/timezone; date; ls -la /etc | grep "#"', 'head -c 5 /usr/share/zoneinfo/Asia/Tokyo; file /usr/share/zoneinfo/Asia/Tokyo; tail -1 /usr/share/zoneinfo/Asia/Tokyo; grep ^FR /usr/share/zoneinfo/zone.tab; md5sum /usr/share/zoneinfo/Europe/Paris'])
    console.log(`$ ${c}\n${await s.executeCommand(c)}`);
});
