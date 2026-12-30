/**
 * What a replayed IOS configuration line costs, and what it must not change.
 *
 * Measured on the lab 04-fin-partie-4 of the Cisco book (1998 `spanning-tree
 * vlan <n>` lines among 3412): 20 566 BPDUs crossed the wire during the opening
 * because every priority re-announced EVERY tree; every candidate command was
 * brought to its canonical form to be authorised at level 15, which nothing
 * can exceed; and the declarations waiting for a command that does not exist
 * were tried again before every line.
 *
 * Discriminated against 476dac4b4: 4 cases of 10 fall there (the two BPDU
 * counts, the canonical forms, the waiting declarations). Pass either way, as
 * non-regression: the BPDU that must still leave (witness), the verdicts at
 * every level, the unreadable table, the parser view, the ambiguous
 * abbreviations, and a declaration made before its command.
 */
import { describe, it, expect, vi } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { CommandTrie } from '@/network/devices/shells/CommandTrie';
import {
  CliAuthorization, CommandLevelTable, ParserViewRegistry,
  type AuthView, type CommandLevelRule,
} from '@/network/devices/shells/cli/CliAuthorization';
import type { CommandCanonicalizer } from '@/network/devices/shells/cli/CommandCanonicalizer';

async function typeAll(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<string[]> {
  const answers: string[] = [];
  for (const line of lines) answers.push(await device.executeCommand(line));
  return answers;
}

async function twoTrunkedSwitches(): Promise<{ left: CiscoSwitch; right: CiscoSwitch }> {
  const left = new CiscoSwitch('switch-cisco', 'LEFT', 8);
  const right = new CiscoSwitch('switch-cisco', 'RIGHT', 8);
  new Cable('trunk').connect(left.getPort('FastEthernet0/1')!, right.getPort('FastEthernet0/1')!);
  for (const sw of [left, right]) {
    await typeAll(sw, 'enable', 'configure terminal', 'vlan 10', 'vlan 20', 'exit',
      'interface FastEthernet0/1', 'switchport mode trunk', 'exit');
  }
  return { left, right };
}

async function vlansAnnouncedBy(sw: CiscoSwitch, line: string): Promise<number[]> {
  const vlans: number[] = [];
  const stop = sw.getBus().subscribe('stp.bpdu.sent', (event) => {
    if (event.payload.deviceId === sw.getId()) vlans.push(event.payload.vlan);
  });
  await sw.executeCommand(line);
  stop();
  return vlans;
}

function authorization(
  table: Map<string, CommandLevelRule> | undefined,
  views = new Map<string, AuthView>(),
  canonicalizer?: CommandCanonicalizer,
): CliAuthorization {
  return new CliAuthorization(
    new CommandLevelTable(() => table), new ParserViewRegistry(() => views), canonicalizer);
}

describe('a priority concerns one spanning tree', () => {
  it('announces the tree of the VLAN it names and no other', async () => {
    const { left } = await twoTrunkedSwitches();
    const vlans = await vlansAnnouncedBy(left, 'spanning-tree vlan 10 priority 4096');
    expect(new Set(vlans)).toEqual(new Set([10]));
  });

  it('announces nothing for a VLAN no port carries', async () => {
    const { left } = await twoTrunkedSwitches();
    expect(await vlansAnnouncedBy(left, 'spanning-tree vlan 777 priority 4096')).toEqual([]);
  });

  it('witness: the neighbour learns the new root of that tree at once, and only of that one', async () => {
    const { left, right } = await twoTrunkedSwitches();
    const rootOf = (vlan: number) => right.getStpAgent().getRootBridgeForInstance(vlan).priority;
    const before = rootOf(20);
    await left.executeCommand('spanning-tree vlan 10 priority 4096');
    expect(rootOf(10)).toBe(4096 + 10);
    expect(rootOf(20)).toBe(before);
  });
});

describe('a session nothing can refuse is not asked twice', () => {
  const canonical = (command: string) => command;
  const counting = () => {
    const canonicalOrSelf = vi.fn((_scope: string, command: string) => canonical(command));
    const keywordsOrSelf = vi.fn((_scope: string, command: string) => canonical(command));
    return { canonicalizer: { canonicalOrSelf, keywordsOrSelf } as unknown as CommandCanonicalizer, canonicalOrSelf, keywordsOrSelf };
  };

  it('does not bring the command to its canonical form at level 15', () => {
    const { canonicalizer, canonicalOrSelf, keywordsOrSelf } = counting();
    const rules = new Map([['exec show version', { level: 7, all: false }]]);
    expect(authorization(rules, undefined, canonicalizer).authorize({
      principal: { level: 15, view: null }, scope: 'configure', command: 'hostname R1', defaultLevel: 15,
    })).toBe('run');
    expect(canonicalOrSelf).not.toHaveBeenCalled();
    expect(keywordsOrSelf).not.toHaveBeenCalled();
  });

  it('gives at every level the verdict of the rule read in full', () => {
    const rules = new Map<string, CommandLevelRule>([
      ['exec show running-config', { level: 5, all: false }],
      ['exec debug', { level: 7, all: true }],
      ['configure hostname', { level: 3, all: false }],
    ]);
    const table = new CommandLevelTable(() => rules);
    const seen = new Set<string>();
    for (const level of [0, 1, 3, 5, 7, 14, 15]) {
      for (const [scope, command, defaultLevel] of [
        ['exec', 'show running-config', 15], ['exec', 'show version', 1], ['exec', 'debug ip rip', 15],
        ['exec', 'reload', 15], ['configure', 'hostname', 15], ['configure', 'interface', 15],
      ] as const) {
        const expected = table.levelOf(scope, command, defaultLevel) <= level ? 'run' : 'absent';
        seen.add(expected);
        expect(authorization(rules).authorize({
          principal: { level, view: null }, scope, command, defaultLevel,
        }), `${level} ${scope} ${command}`).toBe(expected);
      }
    }
    expect([...seen].sort()).toEqual(['absent', 'run']);
  });

  it('still refuses below 15 when the table cannot be read', () => {
    expect(authorization(undefined).authorize({
      principal: { level: 14, view: null }, scope: 'exec', command: 'show version', defaultLevel: 1,
    })).toBe('absent');
  });

  it('a parser view confines a level 15 session as before', () => {
    const views = new Map<string, AuthView>([['OPS', { commands: [] } as unknown as AuthView]]);
    const confined = authorization(new Map(), views);
    vi.spyOn(confined.views, 'visible').mockReturnValue(false);
    expect(confined.authorize({
      principal: { level: 15, view: 'OPS' }, scope: 'exec', command: 'show version', defaultLevel: 1,
    })).toBe('absent');
  });
});

describe('a line is matched without rereading the whole tree', () => {
  it('does not retry the waiting declarations when the tree has not changed', () => {
    const trie = new CommandTrie();
    trie.register('show version', 'version', () => '');
    trie.takesNoArgument('never declared');
    trie.match('show version');
    const lookup = vi.spyOn(trie as unknown as { noeudDeclaratif(path: string): unknown }, 'noeudDeclaratif');
    for (let i = 0; i < 20; i++) trie.match('show version');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('applies a declaration made before its command, whenever the command arrives', () => {
    const trie = new CommandTrie();
    trie.register('show version', 'version', () => 'v');
    trie.takesNoArgument('show clock');
    trie.match('show version');
    trie.registerGreedy('show clock', 'clock', () => 'c');
    expect(trie.enumerateCommandPaths()).toContain('show clock');
    const pending = (trie as unknown as { declarationsEnAttente: unknown[] }).declarationsEnAttente;
    expect(pending).toEqual([]);
  });

  it('keeps the ambiguous abbreviations ambiguous', async () => {
    const router = new CiscoRouter('R1');
    const answers = await typeAll(router, 'enable', 'configure terminal', 'no ip rout', 'ho R2', 'do sh ver');
    expect(answers[2]).toContain('Ambiguous command');
    expect(router.getHostname()).toBe('R2');
    expect(answers[4]).toContain('Cisco IOS Software');
  });
});
