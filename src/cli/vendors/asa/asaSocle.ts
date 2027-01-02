import { CommandTable, type CommandSpec } from '../../CommandTable';
import { newSession, type CliSession } from '../../CliSession';
import { parseCommand } from '../../CommandParser';
import { complete, type CompletionTrigger } from '../../CompletionEngine';
import { CliIncomplete, CliInvalidInput } from '../../../network/devices/shells/cli/CliDiagnostic';
import { ASA_MODES, ASA_PROMPTS, ASA_TOP_LEVEL, ASA_EXEC_LEVEL } from './asaModes';
import { asaAccessFamily, type AsaAccessHost } from './asaAccessFamily';
import { asaConfigurationFamily, type AsaConfigurationHost } from './asaConfigurationFamily';
import { asaAdministrationFamily, type AsaAdministrationHost } from './asaAdministrationFamily';
import { isArgumentSpec } from '../../ArgumentTypes';
import { asaInterfaceFamily, type AsaInterfaceHost } from './asaInterfaceFamily';
import { asaBridgeFamily, type AsaBridgeHost } from './asaBridgeFamily';
import { needsItsOwnNetwork, needsRoutedMode, needsTransparentMode } from './asaFirewallModes';
import { asaRoutingFamily, type AsaRoutingHosts } from './asaRoutingFamily';
import { asaServicePolicyFamily, type AsaServicePolicyHost } from './asaServicePolicyFamily';
import { asaInspectPolicyFamily, type AsaInspectPolicyHost } from './asaInspectPolicyFamily';
import { asaNatFamily, type AsaNatHost } from './asaNatFamily';
import { asaConnectionFamily, type AsaConnectionHost } from './asaConnectionFamily';
import { asaTroubleshootingFamily, type AsaTroubleshootingHost } from './asaTroubleshootingFamily';
import { asaDhcpFamily, type AsaDhcpHost } from './asaDhcpFamily';
import { asaDynamicDnsFamily, type AsaDynamicDnsHost } from './asaDynamicDnsFamily';
import { asaFailoverFamily, type AsaFailoverHost } from './asaFailoverFamily';
import { asaAaaFamily, type AsaAaaHost } from './asaAaaFamily';
import { asaTimeFamily, type AsaBannerHost, type AsaTimeHost } from './asaTimeFamily';
import { asaSnmpFamily, type AsaSnmpHostCommands } from './asaSnmpFamily';
import { asaFlowExportFamily, type AsaFlowExportHost } from './asaFlowExportFamily';
import { asaMulticastFamily, type AsaMulticastHost } from './asaMulticastFamily';
import { asaUtilityFamily, type AsaUtilityHost } from './asaUtilityFamily';
import { asaWebvpnFamily, type AsaWebvpnHost } from './asaWebvpnFamily';
import { ASA_DEBUG_LEGENDS, asaDebugFamily, type AsaDebugHost } from './asaDebugFamily';
import { asaPkiFamily, type AsaPkiHost } from './asaPkiFamily';
import { asaThreatFamily, type AsaThreatHost } from './asaThreatFamily';
import { asaBgpListFamily, type AsaBgpListHost } from './asaBgpListFamily';
import { asaKeyChainFamily, type AsaKeyChainHost } from './asaKeyChainFamily';
import { asaMaintenanceFamily, type AsaMaintenanceHost } from './asaMaintenanceFamily';
import { asaNeighbourFamily, type AsaNeighbourHost } from './asaNeighbourFamily';
import { asaGuardFamily, type AsaGuardHost } from './asaGuardFamily';
import { asaBfdFamily, type AsaBfdHost } from './asaBfdFamily';
import { asaOspf6Family, type AsaOspf6Host } from './asaOspf6Family';
import { asaDhcp6Family, type AsaDhcp6Host } from './asaDhcp6Family';
import { asaIpv6Family, type AsaIpv6Host } from './asaIpv6Family';
import { asaFileFamily, type AsaFileHost } from './asaFileFamily';
import { asaEventFamily, type AsaEventHost } from './asaEventFamily';
import { asaRouteMapFamily, type AsaRouteMapHost } from './asaRouteMapFamily';
import { asaReachabilityFamily, type AsaReachabilityHost } from './asaReachabilityFamily';
import { asaSystemFamily, type AsaPagerHost, type AsaSystemHost } from './asaSystemFamily';
import { asaLoggingFamily, type AsaLoggingHostCommands, type AsaTerminalHost } from './asaLoggingFamily';
import { asaVpnFamily, type AsaVpnHost } from './asaVpnFamily';
import { asaShowFamily, type AsaShowHost } from './asaShowFamily';
import { asaNetworkFamily, type AsaNetworkHost } from './asaNetworkFamily';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export interface HelpLine {
  readonly keyword: string;
  readonly description: string;
}

/**
 * Le socle d'un ASA : une table, trois portes.
 *
 * Ce qui y est declare s'execute, se decrit et se complete par le meme
 * objet — alors que `ASA_VOCABULARY`, `ASA_COMMAND_HELP` et le `switch`
 * du shell etaient trois magasins qu'aucune regle ne tenait ensemble.
 *
 * Il vit dans la couche CLI et non dans le module pare-feu, dont les
 * garde-fous d'architecture veulent qu'un fichier vendeur assemble sans
 * calculer.
 */
export interface AsaSocleHosts {
  readonly show: () => AsaShowHost & AsaNetworkHost;
  readonly access: () => AsaAccessHost;
  readonly interfaces: () => AsaInterfaceHost;
  readonly administration: () => AsaAdministrationHost;
  readonly configuration: () => AsaConfigurationHost;
  readonly routing: () => AsaRoutingHosts;
  readonly servicePolicies: () => AsaServicePolicyHost;
  readonly inspectPolicies: () => AsaInspectPolicyHost;
  readonly translations: () => AsaNatHost;
  readonly connections: () => AsaConnectionHost;
  readonly troubleshooting: () => AsaTroubleshootingHost;
  readonly dhcp: () => AsaDhcpHost;
  readonly ddns: () => AsaDynamicDnsHost;
  readonly failover: () => AsaFailoverHost;
  readonly aaa: () => AsaAaaHost;
  readonly time: () => AsaTimeHost;
  readonly banners: () => AsaBannerHost;
  readonly snmp: () => AsaSnmpHostCommands;
  readonly system: () => AsaSystemHost;
  readonly reachability: () => AsaReachabilityHost;
  readonly routeMaps: () => AsaRouteMapHost;
  readonly files: () => AsaFileHost;
  readonly ipv6: () => AsaIpv6Host;
  readonly dhcp6: () => AsaDhcp6Host;
  readonly ospf6: () => AsaOspf6Host;
  readonly bfd: () => AsaBfdHost;
  readonly guards: () => AsaGuardHost;
  readonly neighbours: () => AsaNeighbourHost;
  readonly maintenance: () => AsaMaintenanceHost;
  readonly keyChains: () => AsaKeyChainHost;
  readonly bgpLists: () => AsaBgpListHost;
  readonly threat: () => AsaThreatHost;
  readonly pki: () => AsaPkiHost;
  readonly utilities: () => AsaUtilityHost;
  readonly debugging: () => AsaDebugHost;
  readonly webvpn: () => AsaWebvpnHost;
  readonly multicast: () => AsaMulticastHost;
  readonly flowExport: () => AsaFlowExportHost;
  readonly events: () => AsaEventHost;
  readonly pager: () => AsaPagerHost;
  readonly logging: () => AsaLoggingHostCommands;
  readonly terminal: () => AsaTerminalHost;
  readonly siteToSite: () => AsaVpnHost;
  readonly bridge: () => AsaBridgeHost;
}

export type AsaRunResult =
  | { readonly status: 'ok'; readonly output: string }
  | { readonly status: 'invalid' | 'incomplete' | 'unknown' }
  | { readonly status: 'ambiguous'; readonly token: string };

const REFUSED: Readonly<Record<'invalid' | 'incomplete' | 'unknown', AsaRunResult>> = {
  invalid: { status: 'invalid' }, incomplete: { status: 'incomplete' }, unknown: { status: 'unknown' },
};

const SETTLED_ABBREVIATIONS: ReadonlyMap<string, string> = new Map([['sh', 'show']]);

const typedWords = (input: string): string[] => input.trimStart().split(/\s+/).filter(Boolean)
  .map((word, index) => (index === 0 ? SETTLED_ABBREVIATIONS.get(word.toLowerCase()) ?? word : word));

export class AsaSocle {
  private readonly table = new CommandTable();
  private readonly fields: Record<string, string | undefined> = {};

  constructor(
    private readonly hostname: () => string,
    private readonly device: unknown,
    hosts: AsaSocleHosts,
    private readonly enter: (mode: string) => void = () => undefined,
    private readonly transparent: () => boolean = () => false,
    private readonly onBridge: () => boolean = () => false,
  ) {
    this.table.settleAbbreviations(SETTLED_ABBREVIATIONS);
    for (const spec of asaShowFamily(hosts.show)) this.declare(spec);
    for (const spec of asaNetworkFamily(hosts.show)) this.declare(spec);
    for (const spec of asaAccessFamily(hosts.access)) this.declare(spec);
    for (const spec of asaAdministrationFamily(hosts.administration)) this.declare(spec);
    for (const spec of asaInterfaceFamily(hosts.interfaces)) this.declare(spec);
    for (const spec of asaServicePolicyFamily(hosts.servicePolicies)) this.declare(spec);
    for (const spec of asaInspectPolicyFamily(hosts.inspectPolicies)) this.declare(spec);
    for (const spec of asaNatFamily(hosts.translations)) this.declare(spec);
    for (const spec of asaConnectionFamily(hosts.connections)) this.declare(spec);
    for (const spec of asaTroubleshootingFamily(hosts.troubleshooting)) this.declare(spec);
    for (const spec of asaDhcpFamily(hosts.dhcp)) this.declare(spec);
    for (const spec of asaDynamicDnsFamily(hosts.ddns)) this.declare(spec);
    for (const spec of asaFailoverFamily(hosts.failover)) this.declare(spec);
    for (const spec of asaAaaFamily(hosts.aaa)) this.declare(spec);
    for (const spec of asaTimeFamily(hosts.time, hosts.banners)) this.declare(spec);
    for (const spec of asaSnmpFamily(hosts.snmp)) this.declare(spec);
    for (const spec of asaFlowExportFamily(hosts.flowExport)) this.declare(spec);
    for (const spec of asaMulticastFamily(hosts.multicast)) this.declare(spec);
    for (const spec of asaPkiFamily(hosts.pki)) this.declare(spec);
    for (const spec of asaUtilityFamily(hosts.utilities)) this.declare(spec);
    for (const spec of asaWebvpnFamily(hosts.webvpn)) this.declare(spec);
    for (const spec of asaDebugFamily(hosts.debugging)) this.declare(spec);
    for (const [path, legend] of ASA_DEBUG_LEGENDS) this.table.describePath(path, legend);
    for (const spec of asaThreatFamily(hosts.threat)) this.declare(spec);
    for (const spec of asaBfdFamily(hosts.bfd)) this.declare(spec);
    for (const spec of asaGuardFamily(hosts.guards)) this.declare(spec);
    for (const spec of asaNeighbourFamily(hosts.neighbours)) this.declare(spec);
    for (const spec of asaMaintenanceFamily(hosts.maintenance)) this.declare(spec);
    for (const spec of asaKeyChainFamily(hosts.keyChains)) this.declare(spec);
    for (const spec of asaBgpListFamily(hosts.bgpLists)) this.declare(spec);
    for (const spec of asaOspf6Family(hosts.ospf6)) this.declare(spec);
    for (const spec of asaIpv6Family(hosts.ipv6)) this.declare(spec);
    for (const spec of asaDhcp6Family(hosts.dhcp6)) this.declare(spec);
    for (const spec of asaFileFamily(hosts.files)) this.declare(spec);
    for (const spec of asaEventFamily(hosts.events)) this.declare(spec);
    for (const spec of asaRouteMapFamily(hosts.routeMaps)) this.declare(spec);
    for (const spec of asaReachabilityFamily(hosts.reachability)) this.declare(spec);
    for (const spec of asaSystemFamily(hosts.system, hosts.pager)) this.declare(spec);
    for (const spec of asaLoggingFamily(hosts.logging, hosts.terminal)) this.declare(spec);
    for (const spec of asaVpnFamily(hosts.siteToSite)) this.declare(spec);
    for (const spec of asaConfigurationFamily(hosts.configuration)) this.declare(spec);
    for (const spec of asaRoutingFamily(hosts.routing)) this.declare(spec);
    for (const spec of asaBridgeFamily(hosts.bridge)) this.declare(spec);
  }

  private declare(spec: CommandSpec): void {
    const [routedOnly, transparentOnly, unbridged] = [needsRoutedMode(spec), needsTransparentMode(spec), needsItsOwnNetwork(spec)];
    this.table.declare(!routedOnly && !transparentOnly && !unbridged ? spec : {
      ...spec, reachableWhen: (session) => !(this.transparent() ? routedOnly : transparentOnly) && !(unbridged && this.onBridge()) && spec.reachableWhen?.(session) !== false,
    });
  }

  private session(mode: string): CliSession {
    const session = newSession(this.hostname(), this.device, {
      hierarchy: ASA_MODES, prompts: ASA_PROMPTS,
      topLevel: ASA_TOP_LEVEL, execLevel: ASA_EXEC_LEVEL,
      initialMode: mode,
    });
    Object.assign(session.fields, this.fields);
    return session;
  }

  keywordsOf(line: string, mode: string): readonly string[] | undefined {
    const parsed = parseCommand(this.table, line, this.session(mode));
    if (parsed.status !== 'ok') return undefined;
    const section = parsed.args.section;
    return [...parsed.spec.path.filter((step): step is string => !isArgumentSpec(step)), ...(section === undefined ? [] : [section.split(/\s+/)[0]])];
  }

  specsOf(word: string, mode: string): readonly CommandSpec[] {
    const session = this.session(mode);
    return this.table.specs().filter((spec) => spec.path[0] === word && spec.hidden !== true && this.table.admetLeMode(spec, session));
  }

  configures(line: string, mode: string): boolean | undefined {
    const parsed = parseCommand(this.table, line, this.session(mode));
    return parsed.status === 'ok' ? !parsed.spec.modes.includes(ASA_EXEC_LEVEL) : undefined;
  }

  run(line: string, mode: string): AsaRunResult {
    const session = this.session(mode);
    const parsed = parseCommand(this.table, line, session);
    if (parsed.status === 'ambiguous') return { status: 'ambiguous', token: parsed.token };
    if (parsed.status === 'incomplete') return REFUSED.incomplete;
    if (parsed.status === 'invalid') return parsed.position > 0 ? REFUSED.invalid : REFUSED.unknown;
    if (parsed.status !== 'ok') return REFUSED.unknown;

    const { spec, args, negated } = parsed;
    if (negated && spec.undo === undefined) return REFUSED.invalid;
    if (!spec.modes.includes(mode) && spec.modes.includes('config')) this.enter('config');
    try {
      const output = negated ? spec.undo!(session, args) : spec.run(session, args);
      if (typeof output !== 'string') return REFUSED.unknown;
      if (!negated && spec.enters !== undefined) {
        this.enter(spec.enters);
        if (spec.contextField && spec.contextFrom) this.fields[spec.contextField] = args[spec.contextFrom];
      }
      return { status: 'ok', output };
    } catch (error) {
      if (error instanceof CliIncomplete) return REFUSED.incomplete;
      if (error instanceof CliInvalidInput) return error.motAbsent() ? REFUSED.incomplete : REFUSED.invalid;
      throw error;
    }
  }

  suggestions(input: string, mode: string, trigger: CompletionTrigger, withPlaces = false): HelpLine[] {
    return complete(this.table, input, this.session(mode), trigger).suggestions
      .filter(suggestion => withPlaces || !suggestion.isArgument)
      .map(suggestion => ({
        keyword: suggestion.value,
        description: suggestion.description,
      }));
  }
}

/**
 * Ce que l'aide doit montrer d'une ligne deja connue.
 *
 * L'aide d'une CLI Cisco decrit ce qui vient APRES le curseur : ayant
 * tape `show `, on veut lire `conn`, pas `show conn`. Le vocabulaire
 * herite de l'ASA etant une liste de LIGNES, il fallait en extraire le
 * mot suivant — sans quoi l'aide proposait de retaper ce qui etait deja
 * ecrit, ce que le routeur du meme depot ne fait pas.
 */
export function continuationOf(line: string, input: string): string | null {
  const typed = input.trimStart();
  const consumed = typed.endsWith(' ') || typed === ''
    ? typed.trim().split(/\s+/).filter(Boolean).length
    : typed.split(/\s+/).filter(Boolean).length - 1;

  const words = line.split(/\s+/).filter(Boolean);
  if (words.length <= consumed) return null;
  return words[consumed];
}

/**
 * Ce qui precede le mot en cours de frappe.
 *
 * Le vocabulaire herite d'un ASA est une liste de LIGNES (`show conn`),
 * la completion du socle une liste de MOTS-CLES : sans ce recollement,
 * un mot-cle arriverait seul dans une liste de lignes.
 */
export function stemOf(input: string): string {
  const words = typedWords(input);
  return (input.endsWith(' ') ? words : words.slice(0, -1)).join(' ');
}

export function mergeHelpLines(
  legacy: readonly HelpLine[], fromSocle: readonly HelpLine[],
): HelpLine[] {
  const merged = [...legacy];
  for (const line of fromSocle) {
    if (!merged.some(known => known.keyword === line.keyword)) merged.push(line);
  }
  return merged.sort((left, right) => left.keyword.localeCompare(right.keyword));
}

/**
 * La tabulation complete un MOT, pas une ligne entiere.
 *
 * L'ASA comparait la frappe au texte complet de chaque commande
 * (`'show conn'.startsWith('sh')`), avec deux consequences mesurees
 * contre un routeur et un commutateur du meme depot : `sh` correspondait
 * a huit lignes et ne resolvait donc jamais, la ou les deux autres
 * plateformes rendent `show ` ; et `conf t` ne correspondait a RIEN,
 * parce que `'configure terminal'` ne commence pas par la chaine
 * `'conf t'` — alors que mot a mot il l'abrege exactement.
 *
 * Une CLI Cisco complete mot par mot. Les trois plateformes le font
 * desormais de la meme facon.
 */
export function wordwiseMatches(
  input: string, lines: readonly string[],
): string[] {
  const typed = typedWords(input);
  const surMotPartiel = !input.endsWith(' ') && typed.length > 0;
  const complets = surMotPartiel ? typed.slice(0, -1) : typed;
  const partiel = surMotPartiel ? typed[typed.length - 1].toLowerCase() : '';

  return [...new Set(lines)].filter(line => {
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length < complets.length) return false;
    for (let index = 0; index < complets.length; index++) {
      if (!words[index].toLowerCase().startsWith(complets[index].toLowerCase())) return false;
    }
    const suite = words[complets.length];
    return suite !== undefined && suite.toLowerCase().startsWith(partiel);
  });
}

export function uniqueWordCompletion(
  input: string, lines: readonly string[],
): string | null {
  const typed = typedWords(input);
  const surMotPartiel = !input.endsWith(' ') && typed.length > 0;
  const rang = surMotPartiel ? typed.length - 1 : typed.length;

  // La ligne rendue est faite des mots de la COMMANDE, pas de ceux
  // tapes : `conf t` doit devenir `configure terminal`, et non
  // `conf terminal`. Une abreviation se developpe, elle ne se recopie
  // pas.
  const prefixes = new Set<string>();
  const suites = new Set<string>();
  for (const line of wordwiseMatches(input, lines)) {
    const words = line.split(/\s+/).filter(Boolean);
    prefixes.add(words.slice(0, rang).join(' '));
    suites.add(words[rang]);
  }
  if (suites.size !== 1 || prefixes.size !== 1) return null;

  return [...[...prefixes][0].split(' ').filter(Boolean), [...suites][0]].join(' ') + ' ';
}

/**
 * Les candidats sont des MOTS a la position du curseur, pas des lignes.
 *
 * La session compte les candidats pour decider si elle complete : l'ASA
 * en rendait un par ligne, donc `sh` en avait huit — toutes commencant
 * pourtant par le meme mot — et la tabulation ne faisait rien, la ou un
 * routeur en rend un seul (`show`) et complete. Mesure faite dans le
 * NAVIGATEUR : l'unite voyait `cliTabComplete('sh')` rendre `show `
 * pendant que la touche ne produisait rien.
 */
export function wordwiseCandidates(
  input: string, lines: readonly string[],
): string[] {
  const typed = typedWords(input);
  const surMotPartiel = !input.endsWith(' ') && typed.length > 0;
  const rang = surMotPartiel ? typed.length - 1 : typed.length;

  const out = new Set<string>();
  for (const line of wordwiseMatches(input, lines)) {
    const words = line.split(/\s+/).filter(Boolean);
    out.add(words.slice(0, rang + 1).join(' '));
  }
  return [...out].sort();
}

/**
 * Tout ce que la machine sait taper a cet endroit, en LIGNES.
 *
 * Le vocabulaire herite en fournit une partie, le socle l'autre — et il
 * faut l'interroger deux fois : a la racine pour les premiers mots, puis
 * sous ce qui est deja tape pour les suivants, sinon `show ver` n'aurait
 * aucun candidat.
 */
export function knownCommandLines(
  input: string,
  vocabulary: readonly string[],
  suggestionsAt: (at: string) => readonly HelpLine[],
): string[] {
  const prefix = input.trimStart();
  const stem = stemOf(input);
  const lines = [
    ...vocabulary,
    ...suggestionsAt('').map(line => line.keyword),
    ...(stem === '' ? [] : suggestionsAt(`${stem} `).map(line => `${stem} ${line.keyword}`)),
  ];
  return [...new Set(lines)].filter(line => line !== prefix).sort();
}

/**
 * L'aide d'une CLI Cisco decrit la SUITE, en colonnes alignees.
 *
 * Une meme suite peut venir de deux sources ; la premiere description
 * non vide gagne, parce qu'une colonne vide est ce que ce rendu existe
 * pour eviter.
 */
export function renderContinuationHelp(
  input: string, lines: readonly HelpLine[],
): string[] {
  const seen = new Map<string, string>();
  for (const line of lines) {
    const suite = continuationOf(line.keyword, input);
    if (suite === null) continue;
    if (!seen.has(suite) || seen.get(suite) === '') seen.set(suite, line.description);
  }
  const large = Math.max(0, ...[...seen.keys()].map(word => word.length));
  return [...seen.entries()].sort((left, right) => left[0].localeCompare(right[0]))
    .map(([suite, description]) => `  ${padToWidth(suite, large + 2)}${description}`.trimEnd());
}

/**
 * Une aide qui ne trouve rien REFUSE, elle ne se tait pas.
 *
 * L'ASA rendait une liste vide pour une commande inconnue, donc un
 * terminal qui appelle `cliHelp` directement n'affichait rien du tout,
 * la ou un routeur et un commutateur du meme depot repondent
 * `% Invalid input detected at '^' marker.`. Le silence est la pire des
 * trois reponses : il ne distingue pas « je ne connais pas » de « je
 * n'ai rien a proposer ici ».
 */
export function helpOrRefusal(lines: readonly string[], refusal: string): string[] {
  return lines.length > 0 ? [...lines] : [refusal];
}
