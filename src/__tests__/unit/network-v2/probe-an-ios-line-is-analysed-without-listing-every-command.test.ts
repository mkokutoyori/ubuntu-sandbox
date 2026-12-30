/*
 * Probe — an IOS line is analysed without listing every command of its mode, and answers what it answered.
 *
 * Measured on e420b5d4c on the closing lab of the Cisco book (3 412 configuration lines replayed at the opening, 2.0 s in Node, 1.4 s after). To know whether
 * an abbreviation is ambiguous between the two command engines, each line built the text of every command that starts like its first word, cut it into words
 * again and compared them one by one.
 *
 * On e420b5d4c three cases of six fall: the walk that replaces the list does not exist there (two cases), and typing a line lists the commands (one case). The
 * three others pass on both sides, they hold the answers: what is refused as ambiguous, the exact word that wins over the longer one that starts like it, and
 * the abbreviations that a real configuration uses.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { CommandTrie } from '@/network/devices/shells/CommandTrie';

type Typable = CiscoRouter | CiscoSwitch;

const AMBIGUOUS = /^% Ambiguous command:/;
const MODES: readonly (readonly string[])[] = [[], ['configure terminal'], ['configure terminal', 'interface GigabitEthernet0/1']];

const machines = (): readonly Typable[] => [new CiscoRouter('R1'), new CiscoSwitch('switch-cisco', 'SW1', 8)];

const activeTrie = (device: Typable): CommandTrie =>
  (device as unknown as { shell: { getActiveTrie(): CommandTrie } }).shell.getActiveTrie();

async function typeAll(device: Typable, ...lines: string[]): Promise<string[]> {
  const answers: string[] = [];
  for (const line of lines) answers.push(await device.executeCommand(line));
  return answers;
}

function pathsWalked(trie: CommandTrie, prefix: string): string[] {
  const walked: string[] = [];
  trie.someCommandPath(prefix, (words) => {
    walked.push(words.join(' '));
    return false;
  });
  return walked;
}

afterEach(() => vi.restoreAllMocks());

describe('the walk goes through the commands the list names', () => {
  it('in every mode, for every first word', async () => {
    let compared = 0;
    for (const device of machines()) {
      for (const mode of MODES) {
        await typeAll(device, 'end', 'enable', ...mode);
        const trie = activeTrie(device);
        for (const prefix of 'abcdefghilmnopqrstuvw') {
          const listed = trie.enumerateCommandPaths(prefix).filter((path) => path !== '').map((path) => path.toLowerCase());
          const walked = new Set(pathsWalked(trie, prefix));
          expect(listed.filter((path) => !walked.has(path)), `${device.getName()} ${mode.join('/')} ${prefix}`).toEqual([]);
          compared += listed.length;
        }
      }
    }
    expect(compared).toBeGreaterThan(500);
  });

  it('and stops at the first one that answers', () => {
    const trie = new CommandTrie();
    for (const path of ['show clock', 'show version', 'shutdown']) trie.register(path, path, () => '');
    const seen: string[] = [];
    expect(trie.someCommandPath('sh', (words) => seen.push(words.join(' ')) > 0 && words.at(-1) === 'clock')).toBe(true);
    expect(seen).toEqual(['show', 'show clock']);
    expect(trie.someCommandPath('z', () => true)).toBe(false);
  });
});

describe('typing a line', () => {
  it('does not list the commands of the mode', async () => {
    const [router] = machines();
    await typeAll(router, 'enable', 'conf t');
    const listed = vi.spyOn(CommandTrie.prototype, 'enumerateCommandPaths');
    const answers = await typeAll(router, 'hostname R9', 'int g0/1', 'ip addr 10.0.0.1 255.255.255.0', 'desc lien', 'no shut', 'exit',
      'ip route 0.0.0.0 0.0.0.0 10.0.0.254', 'router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0', 'end');
    expect(answers.filter((answer) => answer.startsWith('%'))).toEqual([]);
    expect(listed).not.toHaveBeenCalled();
  });

  it('refuses an abbreviation that two commands share', async () => {
    const [router, sw] = machines();
    await typeAll(router, 'enable');
    await typeAll(sw, 'enable');
    for (const device of [router, sw]) {
      for (const line of ['co', 'c t', 'd', 'cl', 're']) {
        expect(await device.executeCommand(line), `${device.getName()} ${line}`).toMatch(AMBIGUOUS);
      }
    }
  });

  it('takes the word spelled out though a longer one starts like it', async () => {
    const [router, sw] = machines();
    await typeAll(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/1');
    expect(await router.executeCommand('ip address 10.1.1.1 255.255.255.0')).toBe('');
    await typeAll(sw, 'enable', 'configure terminal');
    expect(await sw.executeCommand('vlan 10')).toBe('');
    expect(await sw.executeCommand('name SERVEURS')).toBe('');
    await typeAll(sw, 'end');
    expect(await sw.executeCommand('show vlan brief')).toMatch(/^10\s+SERVEURS\s+active/m);
  });

  it('takes the abbreviations a configuration is written with', async () => {
    const [router] = machines();
    const answers = await typeAll(router, 'en', 'conf t', 'int g0/1', 'ip addr 10.2.2.1 255.255.255.0', 'no shut', 'end');
    expect(answers.filter((answer) => answer.startsWith('%'))).toEqual([]);
    expect(await router.executeCommand('sh run int g0/1')).toMatch(/ip address 10\.2\.2\.1 255\.255\.255\.0/);
  });
});
