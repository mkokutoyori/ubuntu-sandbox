/**
 * `show logging` d'IOS, `%SYS-5-RESTART`, `show clock` et le moteur du tutoriel, mesures contre des sorties reelles.
 *
 * Autorites : cinq captures de `show logging` publiees par ntc-templates (tests/cisco_ios/show_logging/
 * cisco_ios_show_logging_{1..5}.raw, dont un c2900 en 15.2(1)T1, capture 3), les exemples de `show logging`
 * de la reference de commandes IOS XE 17.15 (Catalyst 9600) et du manuel MPLS, et l'exemple de `show clock detail`
 * de la reference de securite IOS (« 07:07:35.514 IST Sun Jun 3 2018 », official_docs/cisco/ios-security).
 *
 * Ecarts mesures avant le correctif, sur le routeur du lab 00 du livre Syslog :
 * - le rendu inventait « Timestamp logging: », « Sequence numbers: », « Facility: », « Source interface: » et
 *   « No active syslog hosts », qu'aucune capture ne porte ;
 * - il omettait « No Inactive Message Discriminator. », « No active filter modules. », l'en-tete de colonnes
 *   « Logging Source-Interface:       VRF Name: », et les lignes blanches qui les entourent ;
 * - la suite de « Buffer logging: » etait indentee de 21 espaces, la capture en montre 20 ;
 * - le bloc d'un collecteur tenait en cinq lignes au lieu des sept de la capture ;
 * - il annoncait « sequence number enabled » des que `service sequence-numbers` etait tape, alors que la
 *   capture 3 numerote ses lignes (000050:) ET annonce « sequence number disabled » pour ses deux collecteurs ;
 * - « Monitor logging » comptait chaque message alors qu'aucun terminal ne faisait `terminal monitor` (captures
 *   3 et 4 : 0 message pour le moniteur, des dizaines de milliers pour le tampon) ;
 * - `%SYS-5-RESTART: System restarted --` n'etait suivi d'aucun bandeau (capture 3 : le descripteur du logiciel,
 *   « Technical Support: », « Copyright (c) 1986-… ») ;
 * - `show clock` ecrivait « .000 » en dur ;
 * - une etape `ios` du tutoriel ne montrait aucune des lignes que la console affiche (`%LINK-5-CHANGED` apres
 *   `shutdown`) ;
 * - le rendu d'une etape `ios` ignorait son option `keepBanner` : la ligne « Copyright (c) … » du bandeau disparaissait
 *   du livre alors que l'etape demandait de la garder.
 *
 * 16 cas ; 13 tombent avant le correctif. Passent dans les deux cas : le TEMOIN du moniteur (un terminal en
 * `terminal monitor` compte ses messages, avant comme apres), le TEMOIN du tampon du tutoriel (la ligne que la
 * console ne montrait pas etait bien dans `show logging`) et le TEMOIN du rendu (sans `keepBanner`, la ligne de
 * copyright est retiree, avant comme apres).
 *
 * La ligne « Compiled … by prod_rel_team » du bandeau n'est pas rendue : aucune capture de 15.7(3)M5 n'a pu etre
 * trouvee, et la date de compilation ne s'invente pas ; elle est notee dans TODO.md.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { Equipment } from '@/network';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { runTutorial, type TutorialRecord } from '@/labs/tutorial/engine';
import { renderStep } from '@/labs/tutorial/render';
import type { LoggingMonitorSource } from '@/network/devices/inspection/config/LoggingConfig';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Cli { executeCommand(cmd: string): Promise<string>; getName(): string }

const run = async (device: Cli, commands: string[]): Promise<string> => {
  let last = '';
  for (const command of commands) last = await device.executeCommand(command);
  return last;
};

const shownAfter = (router: CiscoRouter, commands: string[]): Promise<string> =>
  run(router, ['enable', 'configure terminal', ...commands, 'end', 'show logging']);

const restartBlock = (shown: string): string[] => {
  const lines = shown.split('\n');
  const at = lines.findIndex((line) => line.includes('%SYS-5-RESTART: System restarted --'));
  return at < 0 ? [] : lines.slice(at, at + 4);
};

async function exportedRouter(): Promise<TopologyExport> {
  const router = new CiscoRouter('R1', 0, 0);
  const sw = new CiscoSwitch('switch-cisco', 'SW1', 26, 0, 0);
  const connections = [buildConnection(router, 'GigabitEthernet0/0', sw, 'FastEthernet0/1', 'ethernet')]
    .filter((connection) => connection !== null);
  await run(router, ['enable', 'configure terminal', 'hostname R1', 'interface GigabitEthernet0/0',
    'ip address 192.168.10.1 255.255.255.0', 'no shutdown', 'end']);
  const devices = new Map<string, Equipment>([router, sw].map((device) => [device.getId(), device]));
  const exported = exportTopology('captures', devices, connections);
  EquipmentRegistry.resetInstance();
  return JSON.parse(JSON.stringify(exported)) as TopologyExport;
}

describe('show logging suit la mise en page des captures IOS', () => {
  beforeEach(() => {
    restoreProductionDefaults();
    EquipmentRegistry.resetInstance();
  });

  it('les deux sections de discriminateurs sont annoncees vides, avec les lignes blanches de la capture', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), []);
    expect(shown).toMatch(/filtering disabled\)\n\nNo Active Message Discriminator\.\n\n\n\nNo Inactive Message Discriminator\.\n\n\n {4}Console logging: /);
  });

  it('les modules de filtrage sont annonces entre deux lignes blanches, avant la destination trap', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), []);
    expect(shown).toMatch(/ {4}Persistent logging: disabled\n\nNo active filter modules\.\n\n {4}Trap logging: level informational, /);
  });

  it('la suite de « Buffer logging » est indentee de 20 espaces, celle de « Console logging » de 21', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), []);
    expect(shown).toMatch(/ {4}Buffer logging: {2}level debugging, \d+ messages logged, xml disabled,\n {20}filtering disabled\n/);
    expect(shown).toMatch(/ {4}Console logging: level debugging, \d+ messages logged, xml disabled,\n {21}filtering disabled\n/);
  });

  it('un collecteur tient en sept lignes, et l\'en-tete de l\'interface source les suit', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), ['logging host 10.12.55.11']);
    expect(shown).toContain([
      '        Logging to 10.12.55.11  (udp port 514, audit disabled,',
      '              link up),',
    ].join('\n'));
    expect(shown).toMatch(new RegExp([
      ' {14}\\d+ message lines logged,',
      ' {14}0 message lines rate-limited,',
      ' {14}0 message lines dropped-by-MD,',
      ' {14}xml disabled, sequence number disabled',
      ' {14}filtering disabled',
      ' {8}Logging Source-Interface: {7}VRF Name:',
      '',
      'Log Buffer \\(4096 bytes\\):',
    ].join('\n')));
  });

  it('sans collecteur, la destination trap est suivie de l\'en-tete de l\'interface source et de rien d\'autre', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), []);
    expect(shown).toMatch(/message lines logged\n {8}Logging Source-Interface: {7}VRF Name:\n\nLog Buffer/);
  });

  it('aucune des lignes qu\'aucune capture ne porte', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), [
      'logging facility local5', 'logging source-interface GigabitEthernet0/0', 'service sequence-numbers',
    ]);
    for (const invented of ['Timestamp logging:', 'Sequence numbers:', 'Facility:', 'Source interface:', 'No active syslog hosts']) {
      expect(shown, invented).not.toContain(invented);
    }
  });

  it('`service sequence-numbers` numerote les lignes sans changer le « sequence number » du collecteur (capture 3)', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), [
      'service sequence-numbers', 'logging host 10.12.55.11', 'interface GigabitEthernet0/1', 'no shutdown', 'shutdown',
    ]);
    expect(shown).toMatch(/^\d{6}: .*%LINK-5-CHANGED/m);
    expect(shown).toContain('              xml disabled, sequence number disabled');
  });

  it('sans terminal en `terminal monitor`, le moniteur ne compte rien quand le tampon compte', async () => {
    const shown = await shownAfter(new CiscoRouter('R1', 0, 0), ['interface GigabitEthernet0/1', 'no shutdown', 'shutdown']);
    expect(shown).toMatch(/Monitor logging: level debugging, 0 messages logged,/);
    expect(shown).toMatch(/Buffer logging: {2}level debugging, [1-9]\d* messages logged,/);
  });

  it('TEMOIN : un terminal en `terminal monitor` fait compter ce qu\'il recoit', async () => {
    const router = new CiscoRouter('R1', 0, 0);
    const received: string[] = [];
    const source = (router as unknown as { getLoggingConfig(): LoggingMonitorSource }).getLoggingConfig();
    const off = source.subscribeMonitor((line) => { received.push(line); });
    const shown = await shownAfter(router, ['interface GigabitEthernet0/1', 'no shutdown', 'shutdown']);
    off();
    expect(received.some((line) => line.includes('%LINK-5-CHANGED'))).toBe(true);
    expect(shown).toMatch(/Monitor logging: level debugging, [1-9]\d* messages logged,/);
  });
});

describe('%SYS-5-RESTART porte le bandeau du logiciel', () => {
  beforeEach(() => {
    restoreProductionDefaults();
    EquipmentRegistry.resetInstance();
  });

  it('un `reload` ecrit le descripteur, le support et le copyright sous le RESTART', async () => {
    const router = new CiscoRouter('R1', 0, 0);
    await run(router, ['enable', 'reload']);
    const block = restartBlock(await run(router, ['enable', 'show logging']));
    expect(block.slice(1)).toEqual([
      'Cisco IOS Software, C2900 Software (C2900-UNIVERSALK9-M), Version 15.7(3)M5, RELEASE SOFTWARE (fc1)',
      'Technical Support: http://www.cisco.com/techsupport',
      'Copyright (c) 1986-2025 by Cisco Systems, Inc.',
    ]);
  });

  it('un routeur rouvert par l\'import ecrit le meme bandeau', async () => {
    const { deviceInstances } = await importTopology(await exportedRouter());
    const router = [...deviceInstances.values()].find((device) => device.getName() === 'R1') as unknown as Cli;
    const block = restartBlock(await run(router, ['enable', 'show logging']));
    expect(block[1]).toBe('Cisco IOS Software, C2900 Software (C2900-UNIVERSALK9-M), Version 15.7(3)M5, RELEASE SOFTWARE (fc1)');
  });
});

describe('show clock lit les millisecondes de l\'horloge', () => {
  it('une horloge avancee de 1234 ms ne se lit plus « .000 »', async () => {
    restoreProductionDefaults();
    const scheduler = new VirtualTimeScheduler();
    __setDefaultScheduler(scheduler);
    const router = new CiscoRouter('R1', 0, 0);
    await run(router, ['enable', 'clock set 13:00:00 18 Dec 2026']);
    scheduler.advance(1234);
    expect(await router.executeCommand('show clock')).toMatch(/^\*?13:00:01\.234 UTC Fri Dec 18 2026$/);
  });
});

describe('une etape `ios` du tutoriel montre ce que la console affiche', () => {
  beforeEach(() => {
    restoreProductionDefaults();
    EquipmentRegistry.resetInstance();
  });

  it('`shutdown` est suivi de son %LINK-5-CHANGED, et `end` de son %SYS-5-CONFIG_I', async () => {
    const router = new CiscoRouter('R1', 0, 0);
    await router.executeCommand('enable');
    const { records } = await runTutorial(new Map<string, Equipment>([['R1', router]]), [
      { id: 'coupure', device: 'R1', kind: 'ios', input: 'configure terminal\ninterface GigabitEthernet0/1\nno shutdown\nshutdown\nend', expects: [] },
    ]);
    const parts = records[0].parts;
    expect(parts[3].output).toContain('%LINK-5-CHANGED: Interface GigabitEthernet0/1, changed state to administratively down');
    expect(parts[4].output).toContain('%SYS-5-CONFIG_I: Configured from console by console');
  });

  it('TEMOIN : la meme ligne est dans le tampon', async () => {
    const router = new CiscoRouter('R1', 0, 0);
    await router.executeCommand('enable');
    const { records } = await runTutorial(new Map<string, Equipment>([['R1', router]]), [
      { id: 'coupure', device: 'R1', kind: 'ios', input: 'configure terminal\ninterface GigabitEthernet0/1\nno shutdown\nshutdown\nend', expects: [] },
      { id: 'tampon', device: 'R1', kind: 'ios', input: 'show logging', expects: [] },
    ]);
    expect(records[1].output).toContain('%LINK-5-CHANGED: Interface GigabitEthernet0/1, changed state to administratively down');
  });
});

describe('le rendu d\'une etape `ios` respecte `keepBanner`', () => {
  const record = (keepBanner: boolean): TutorialRecord => ({
    step: { id: 'bandeau', device: 'R1', kind: 'ios', input: 'show logging', expects: [], keepBanner },
    command: 'show logging',
    output: '',
    parts: [{ command: 'show logging', prompt: 'R1#', output: '*Dec 18 21:01:20.545: %SYS-5-RESTART: System restarted --\nCopyright (c) 1986-2025 by Cisco Systems, Inc.' }],
    missing: [],
    forbidden: [],
  });

  it('avec `keepBanner`, la ligne de copyright reste dans le livre', () => {
    expect(renderStep(record(true), {})).toContain('Copyright (c) 1986-2025 by Cisco Systems, Inc.');
  });

  it('TEMOIN : sans `keepBanner`, elle est retiree comme les autres bandeaux', () => {
    expect(renderStep(record(false), {})).not.toContain('Copyright');
  });
});
