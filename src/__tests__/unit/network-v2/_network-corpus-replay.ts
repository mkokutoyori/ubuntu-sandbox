import type { LinuxPC } from '@/network/devices/LinuxPC';

const VOLATILE: readonly (readonly [RegExp, string])[] = [
  [/time=\d+(?:\.\d+)? ms/g, 'time=<t> ms'],
  [/(packet loss, time) \d+ms/g, '$1 <t>ms'],
  [/rtt min\/avg\/max\/mdev = [\d./]+ ms/g, 'rtt min/avg/max/mdev = <t> ms'],
  [/DiG 9\.18\.\S+/g, 'DiG <version>'],
  [/status: \w+, id: \d+/g, 'status: <rcode>, id: <id>'],
  [/;; flags: [a-z ]+;/g, ';; flags: <flags>;'],
  [/(EDNS: version: 0, flags:; udp:) \d+/g, '$1 <size>'],
  [/;; Query time: \d+ msec/g, ';; Query time: <t> msec'],
  [/;; SERVER: .*/g, ';; SERVER: <server>'],
  [/;; WHEN: .*/g, ';; WHEN: <date>'],
  [/tables v1\.8\.\d+/g, 'tables v<version>'],
  [/^[0-9A-F]{16}:error:/gm, '<thread>:error:'],
  [/(\.c:)\d+:/g, '$1<line>:'],
];

export const withoutVolatileValues = (text: string): string =>
  VOLATILE.reduce((masked, [pattern, replacement]) => masked.replace(pattern, replacement), text).replace(/\n+$/, '').replace(/(^|\n)\n*(rc=\d+)$/, '$1$2');

export async function replayWithSeparateStreams(machine: LinuxPC, command: string): Promise<string> {
  const run = machine.executeCommand(`{ ${command} ; } 2>/tmp/w/.stderr; echo rc=$?`);
  const typed = await Promise.race([run, new Promise<null>((resolve) => { setTimeout(() => resolve(null), 8000); })]);
  if (typed === null) return '<timeout>';
  const printed = typed.replace(/\n+$/, '');
  const at = printed.lastIndexOf('rc=');
  const errors = await machine.executeCommand('cat /tmp/w/.stderr');
  const ended = (text: string): string => (text === '' || text.endsWith('\n') ? text : `${text}\n`);
  return `${ended(printed.slice(0, at))}${ended(errors)}${printed.slice(at)}`;
}
