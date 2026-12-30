import { parseSharedSecret, type SharedSecret } from '@/network/core/secrets/SharedSecret';
import { simulationNowMs } from '@/network/core/SystemClock';
import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { CommandSpec } from '@/cli/CommandTable';
import type { OptionSpec } from '@/cli/OptionBag';
import { CliIncomplete, CliInvalidInput } from '../cli/CliDiagnostic';
import type { DomainStripping } from '../../router/aaa/UsernameRouting';
import { DEFAULT_LOAD_BALANCE_BATCH } from '../../../radius/ServerSelector';
import type {
  CiscoSecurityConfig, RadiusServer, TacacsServer,
} from '../../router/security/CiscoSecurityConfig';
import {
  newTacacsServerStats,
} from '../../router/security/CiscoSecurityConfig';

const MODES = ['config'] as const;

export const RADIUS_SERVER_MODE = 'config-radius-server';
export const TACACS_SERVER_MODE = 'config-tacacs-server';

/**
 * Les bornes des deux familles, declarees UNE fois.
 *
 * Elles l'etaient deux fois : `RADIUS_HOST_RANGES` les portait en
 * nombres pour la forme `host`, et `RADIUS_SERVER_CONTINUATIONS` les
 * reecrivait en chaines (`<1-1000>`) pour l'aide du trie. Deux ecritures
 * d'un meme fait, et c'est la seconde qui TRANCHAIT — le trie appliquait
 * la plage annoncee par les continuations — tandis que le gestionnaire
 * de la forme GLOBALE n'en lisait aucune : `radius-server timeout 99999`
 * passait, sur un reglage que la meme machine annonce `<1-1000>`.
 */
export const RADIUS_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  'auth-port': [0, 65535],
  'acct-port': [0, 65535],
  timeout: [1, 1000],
  retransmit: [0, 100],
};

export const TACACS_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  port: [1, 65535],
  timeout: [1, 1000],
};

export const RADIUS_DEADTIME_RANGE: readonly [number, number] = [0, 1440];
export const RADIUS_DEAD_CRITERIA_RANGES: Readonly<Record<'time' | 'tries', readonly [number, number]>> = {
  time: [1, 120],
  tries: [1, 100],
};

const DELIMITER_CHARACTERS = '@/$%\\#-';

function delimiterSet(text: string | undefined): string {
  if (text === undefined) return '';
  const chars = text.replace(/\\\\/g, '\\');
  if (chars.length === 0 || chars.length > 7) throw new CliInvalidInput({ token: text });
  for (const c of chars) if (!DELIMITER_CHARACTERS.includes(c)) throw new CliInvalidInput({ token: text });
  return chars;
}

function domainStrippingSpec(
  id: string, head: 'radius-server' | 'tacacs-server', who: string,
  stripping: () => DomainStripping,
): CommandSpec {
  const options: OptionSpec[] = [
    { keyword: 'right-to-left', description: 'Parse the username from right to left' },
    {
      keyword: 'prefix-delimiter', description: 'Strip a prefix up to one of these characters',
      argument: { name: 'prefix-delimiter', type: 'WORD', description: 'Prefix delimiter characters (@ / $ % \\ # -)' },
    },
    {
      keyword: 'delimiter', description: 'Strip a suffix from one of these characters',
      argument: { name: 'delimiter', type: 'WORD', description: 'Suffix delimiter characters (@ / $ % \\ # -)' },
    },
    {
      keyword: 'strip-suffix', description: 'Strip only this suffix',
      argument: { name: 'strip-suffix', type: 'WORD', description: 'Suffix to strip' },
    },
    {
      keyword: 'vrf', description: 'Restrict the rule to one VRF',
      argument: { name: 'vrf', type: 'WORD', description: 'VRF name' },
    },
  ];
  return {
    id, path: [head, 'domain-stripping'],
    description: `Strip the domain from the username sent to the ${who} server`,
    modes: MODES, minPrivilege: 15,
    options,
    run: (_s, args) => {
      if (args['strip-suffix'] !== undefined) {
        stripping().addSuffix(args.vrf, args['strip-suffix']);
        return '';
      }
      stripping().configure(args.vrf, {
        rightToLeft: args['right-to-left'] !== undefined,
        prefixDelimiters: delimiterSet(args['prefix-delimiter']),
        suffixDelimiters: args.delimiter !== undefined ? delimiterSet(args.delimiter) : undefined,
      });
      return '';
    },
    undo: (_s, args) => {
      if (args['strip-suffix'] !== undefined) stripping().removeSuffix(args.vrf, args['strip-suffix']);
      else stripping().remove(args.vrf);
      return '';
    },
  };
}

export interface AaaServerHost {
  security(): CiscoSecurityConfig;
  selectRadiusServer(name: string): void;
  selectTacacsServer(name: string): void;
  sealAlert(secret: SharedSecret): string;
}

const nom = (quoi: string): ArgumentSpec =>
  ({ name: 'nom', type: 'WORD', description: `Name of the ${quoi} server` });

const adresse = (quoi: string): ArgumentSpec =>
  ({ name: 'adresse', type: 'IP_ADDR', description: `IP address of the ${quoi} server` });

const cle: ArgumentSpec =
  { name: 'cle', type: 'REST', literal: 'LINE', description: 'The shared key itself' };

const cleGlobale: ArgumentSpec = cle;

const KEY_ENCODINGS = [
  { keyword: '0', description: 'Specifies an UNENCRYPTED key will follow' },
  { keyword: '6', description: 'Specifies an ENCRYPTED key will follow' },
  { keyword: '7', description: 'Specifies HIDDEN key will follow' },
];

const typedKey = (args: Record<string, string | undefined>): SharedSecret | undefined =>
  (args.cle === undefined ? undefined : parseSharedSecret(args.encoding === undefined ? args.cle : `${args.encoding} ${args.cle}`));

/*
 * La valeur est declaree FACULTATIVE parce que la NEGATION s'en passe :
 * `no radius-server timeout` retablit le defaut sans nommer de valeur,
 * comme sur IOS. Le socle ne sait pas encore dire « exigee au positif,
 * facultative au negatif » — `undoRequiresArgument` porte la nuance
 * inverse et n'est lue que par l'aide — donc c'est le gestionnaire qui
 * refuse la forme positive nue, avec le meme `% Incomplete command.`
 * que la machine reelle. La PLAGE, elle, reste declaree et appliquee
 * par l'analyse des que la valeur est presente.
 */
const entier = (
  bornes: readonly [number, number], description: string,
): ArgumentSpec => ({ name: 'valeur', type: 'INT', range: bornes, description });

/**
 * Ce qui suit une adresse est un SAC D'OPTIONS, pas une suite.
 *
 * IOS les accepte dans n'importe quel ordre et au plus une fois
 * chacune, ce que le trie exprimait par des continuations lues par
 * l'aide et par une boucle ecrite a la main lue par l'analyse — deux
 * ecritures d'une meme grammaire. Le sac porte la regle une fois, donc
 * `?` apres l'adresse annonce exactement ce que l'analyse accepte, et
 * la borne de chaque option est celle que l'aide affiche.
 */
function optionsDeServeur(
  bornes: Readonly<Record<string, readonly [number, number]>>,
  descriptions: Readonly<Record<string, string>>,
): OptionSpec[] {
  const sac: OptionSpec[] = Object.keys(bornes).map((mot) => ({
    keyword: mot, description: descriptions[mot],
    argument: {
      name: mot, type: 'INT', range: bornes[mot],
      description: mot.endsWith('port') ? 'Port number'
        : mot === 'timeout' ? 'Wait time in seconds' : 'Number of retries',
    } as ArgumentSpec,
  }));
  /*
   * La cle d'un serveur est UN jeton ici, la ou la forme GLOBALE prend
   * la ligne entiere : `tacacs-server host 1.1.1.1 key SEC port 49` est
   * une saisie legitime, donc la cle ne peut pas manger ce qui la suit.
   */
  sac.push({
    keyword: 'key', description: 'Per-server encryption key',
    argument: {
      name: 'encoding', type: 'WORD', optional: true, skippable: true, pattern: /^[067]$/, values: KEY_ENCODINGS, description: 'Encoding of the key',
    },
    moreArguments: [{
      name: 'cle', type: 'WORD', literal: 'LINE',
      description: 'The shared key itself',
    }],
  });
  return sac;
}

const RADIUS_OPTIONS = optionsDeServeur(RADIUS_RANGES, {
  'auth-port': 'UDP port for RADIUS authentication server',
  'acct-port': 'UDP port for RADIUS accounting server',
  timeout: 'Time to wait for a RADIUS server to reply',
  retransmit: 'Number of retries to an active server',
});

const TACACS_OPTIONS = optionsDeServeur(TACACS_RANGES, {
  port: 'TCP port the server listens on',
  timeout: 'Time to wait for a TACACS+ server to reply',
});

/**
 * `radius-server`, `tacacs-server`, `radius server` et `tacacs server`
 * declares au lieu d'etre avales.
 *
 * Les quatre tetes etaient GLOUTONNES, et les quatre finissaient par un
 * `return ''` : `radius zorglub`, `radius server` sans nom,
 * `radius-server zorglub` et `no tacacs-server zorglub` etaient donc
 * acceptes EN SILENCE — l'operateur croyait avoir declare un serveur et
 * n'avait rien declare, sur la famille dont c'est justement le defaut le
 * plus couteux, puisqu'une authentification qui ne trouve pas son
 * serveur echoue sans dire pourquoi.
 *
 * Ce que la declaration apporte, et que le gestionnaire ne pouvait pas
 * porter : le nom du serveur est EXIGE, chaque reglage global porte sa
 * plage — donc `radius-server timeout 1001` est refuse par la meme
 * declaration qui l'annonce — et un mot de trop ne se perd plus.
 */
export function aaaServerSpecs(ctx: () => AaaServerHost): CommandSpec[] {
  const keep = (defaults: { key?: SharedSecret }, typed: string): string => {
    defaults.key = parseSharedSecret(typed);
    return ctx().sealAlert(defaults.key);
  };
  const radius = (): Map<string, RadiusServer> => ctx().security().radiusServers;
  const tacacs = (): Map<string, TacacsServer> => ctx().security().tacacsServers;

  const globalRadius = (
    id: string, mot: string, bornes: readonly [number, number],
    description: string, valeurDescription: string,
    pose: (n: number) => void, defait: () => void,
  ): CommandSpec => ({
    id, path: ['radius-server', mot, entier(bornes, valeurDescription)],
    description, modes: MODES, minPrivilege: 15,
    undoOmitsArguments: true,
    run: (_s, args) => { pose(Number(args.valeur)); return ''; },
    undo: () => { defait(); return ''; },
  });

  const globalTacacs = (
    id: string, mot: string, bornes: readonly [number, number],
    description: string, valeurDescription: string,
    pose: (n: number) => void, defait: () => void,
  ): CommandSpec => ({
    id, path: ['tacacs-server', mot, entier(bornes, valeurDescription)],
    description, modes: MODES, minPrivilege: 15,
    undoOmitsArguments: true,
    run: (_s, args) => { pose(Number(args.valeur)); return ''; },
    undo: () => { defait(); return ''; },
  });

  return [
    {
      id: 'radius-server-named',
      path: ['radius', 'server', nom('RADIUS')],
      description: 'RADIUS server configuration',
      undoDescription: 'Remove a named RADIUS server',
      modes: MODES, minPrivilege: 15,
      enters: RADIUS_SERVER_MODE,
      run: (_s, args) => {
        const nomServeur = args.nom;
        const existant = radius().get(nomServeur);
        radius().set(nomServeur, existant ?? {
          name: nomServeur, configuredAtMs: simulationNowMs(), serverId: ctx().security().allocateServerId(),
        });
        ctx().selectRadiusServer(nomServeur);
        return '';
      },
      undo: (_s, args) => { radius().delete(args.nom); return ''; },
    },
    {
      id: 'tacacs-server-named',
      path: ['tacacs', 'server', nom('TACACS+')],
      description: 'TACACS+ server configuration',
      undoDescription: 'Remove a named TACACS+ server',
      modes: MODES, minPrivilege: 15,
      enters: TACACS_SERVER_MODE,
      run: (_s, args) => {
        const nomServeur = args.nom;
        const existant = tacacs().get(nomServeur);
        tacacs().set(nomServeur, existant ?? {
          name: nomServeur, singleConnection: false,
          stats: newTacacsServerStats(),
        });
        ctx().selectTacacsServer(nomServeur);
        return '';
      },
      undo: (_s, args) => { tacacs().delete(args.nom); return ''; },
    },
    {
      id: 'radius-server-host',
      path: ['radius-server', 'host', adresse('RADIUS')],
      description: 'Specify a RADIUS server',
      modes: MODES, minPrivilege: 15,
      options: RADIUS_OPTIONS,
      run: (_s, args) => {
        const hote = args.adresse;
        const nombre = (mot: string): number | undefined =>
          args[mot] === undefined ? undefined : Number(args[mot]);
        const existant = radius().get(hote);
        if (existant) {
          existant.key = args.cle === undefined ? existant.key : typedKey(args);
          existant.authPort = nombre('auth-port');
          existant.acctPort = nombre('acct-port');
          existant.timeoutSec = nombre('timeout') ?? existant.timeoutSec;
          existant.retransmit = nombre('retransmit') ?? existant.retransmit;
          return '';
        }
        radius().set(hote, {
          name: hote, address: hote, key: typedKey(args),
          authPort: nombre('auth-port'), acctPort: nombre('acct-port'),
          timeoutSec: nombre('timeout'), retransmit: nombre('retransmit'),
          legacySpelling: true, configuredAtMs: simulationNowMs(), serverId: ctx().security().allocateServerId(),
        });
        return '';
      },
      undo: (_s, args) => { radius().delete(args.adresse); return ''; },
    },
    {
      id: 'tacacs-server-host',
      path: ['tacacs-server', 'host', adresse('TACACS+')],
      description: 'Specify a TACACS+ server',
      modes: MODES, minPrivilege: 15,
      options: TACACS_OPTIONS,
      run: (_s, args) => {
        const hote = args.adresse;
        const nombre = (mot: string): number | undefined =>
          args[mot] === undefined ? undefined : Number(args[mot]);
        const existant = tacacs().get(hote);
        if (existant) {
          existant.key = args.cle === undefined ? existant.key : typedKey(args);
          existant.port = nombre('port');
          existant.timeoutSec = nombre('timeout') ?? existant.timeoutSec;
          return '';
        }
        tacacs().set(hote, {
          name: hote, address: hote, key: typedKey(args),
          port: nombre('port'), timeoutSec: nombre('timeout'),
          singleConnection: false, legacySpelling: true,
          stats: newTacacsServerStats(),
        });
        return '';
      },
      undo: (_s, args) => { tacacs().delete(args.adresse); return ''; },
    },
    {
      id: 'ip-radius-source-interface',
      path: ['ip', 'radius', 'source-interface', {
        name: 'interface', type: 'INTERFACE', description: 'Interface whose address RADIUS packets carry',
      }],
      description: 'Specify interface for source address in RADIUS packets',
      modes: MODES, minPrivilege: 15,
      undoOmitsArguments: true,
      run: (_s, args) => { ctx().security().radiusDefaults.sourceInterface = args.interface; return ''; },
      undo: () => { ctx().security().radiusDefaults.sourceInterface = undefined; return ''; },
    },
    {
      id: 'radius-server-key',
      path: ['radius-server', 'key', cleGlobale],
      description: 'Encryption key shared with the RADIUS servers',
      modes: MODES, minPrivilege: 15,
      undoOmitsArguments: true,
      run: (_s, args) => { return keep(ctx().security().radiusDefaults, args.cle); },
      undo: () => { ctx().security().radiusDefaults.key = undefined; return ''; },
    },
    {
      id: 'tacacs-server-key',
      path: ['tacacs-server', 'key', cleGlobale],
      description: 'Encryption key shared with the TACACS+ servers',
      modes: MODES, minPrivilege: 15,
      undoOmitsArguments: true,
      run: (_s, args) => { return keep(ctx().security().tacacsDefaults, args.cle); },
      undo: () => { ctx().security().tacacsDefaults.key = undefined; return ''; },
    },
    globalRadius('radius-server-timeout', 'timeout', RADIUS_RANGES.timeout,
      'Time to wait for a RADIUS server to reply', 'Wait time in seconds',
      (n) => { ctx().security().radiusDefaults.timeoutSec = n; },
      () => { ctx().security().radiusDefaults.timeoutSec = undefined; }),
    globalRadius('radius-server-retransmit', 'retransmit', RADIUS_RANGES.retransmit,
      'Number of retries to an active server', 'Number of retries',
      (n) => { ctx().security().radiusDefaults.retransmit = n; },
      () => { ctx().security().radiusDefaults.retransmit = undefined; }),
    globalRadius('radius-server-deadtime', 'deadtime', RADIUS_DEADTIME_RANGE,
      'Time to skip a RADIUS server marked dead', 'Minutes a dead server is skipped',
      (n) => { ctx().security().radiusDefaults.deadtimeMinutes = n === 0 ? undefined : n; },
      () => { ctx().security().radiusDefaults.deadtimeMinutes = undefined; }),
    {
      id: 'radius-server-optional-passwords',
      path: ['radius-server', 'optional-passwords'],
      description: 'Make the first RADIUS request without password verification',
      undoDescription: 'Always ask for the password before the first RADIUS request',
      modes: MODES, minPrivilege: 15,
      run: () => { ctx().security().radiusDefaults.optionalPasswords = true; return ''; },
      undo: () => { ctx().security().radiusDefaults.optionalPasswords = undefined; return ''; },
    },
    {
      id: 'radius-server-dead-criteria',
      path: ['radius-server', 'dead-criteria'],
      description: 'Set the criteria used to decide that a RADIUS server is dead',
      modes: MODES, minPrivilege: 15,
      requiresOneOption: true,
      options: (['time', 'tries'] as const).map((mot): OptionSpec => ({
        keyword: mot,
        description: mot === 'time'
          ? 'Seconds since the last valid reply before the server is marked dead'
          : 'Consecutive timeouts before the server is marked dead',
        argument: {
          name: mot, type: 'INT', range: RADIUS_DEAD_CRITERIA_RANGES[mot],
          description: mot === 'time' ? 'Seconds' : 'Number of tries',
        } as ArgumentSpec,
      })),
      run: (_s, args) => {
        const defaults = ctx().security().radiusDefaults;
        if (args.time !== undefined) defaults.deadCriteriaTimeSec = Number(args.time);
        if (args.tries !== undefined) defaults.deadCriteriaTries = Number(args.tries);
        return '';
      },
      undo: (_s, args) => {
        const defaults = ctx().security().radiusDefaults;
        const both = args.time === undefined && args.tries === undefined;
        if (both || args.time !== undefined) defaults.deadCriteriaTimeSec = undefined;
        if (both || args.tries !== undefined) defaults.deadCriteriaTries = undefined;
        return '';
      },
    },
    {
      id: 'radius-server-directed-request',
      path: ['radius-server', 'directed-request'],
      description: 'Allow user to specify the RADIUS server to use with @server',
      undoDescription: 'Disable directed-request',
      modes: MODES, minPrivilege: 15,
      options: [{ keyword: 'restricted', description: 'Restrict queries to directed request servers only' }],
      run: (_s, args) => {
        ctx().security().radiusDefaults.directedRequest = { restricted: args.restricted !== undefined };
        return '';
      },
      undo: (_s, args) => {
        const defaults = ctx().security().radiusDefaults;
        if (args.restricted !== undefined && defaults.directedRequest) defaults.directedRequest.restricted = false;
        else defaults.directedRequest = undefined;
        return '';
      },
    },
    {
      id: 'tacacs-server-directed-request',
      path: ['tacacs-server', 'directed-request'],
      description: 'Allow user to specify the TACACS+ server to use with @server',
      undoDescription: 'Send the entire string to the default server',
      modes: MODES, minPrivilege: 15,
      options: [
        { keyword: 'restricted', description: 'Restrict queries to directed request servers only' },
        { keyword: 'no-truncate', description: 'Do not truncate the @hostname from the username' },
      ],
      run: (_s, args) => {
        ctx().security().tacacsDefaults.directedRequest = {
          restricted: args.restricted !== undefined, noTruncate: args['no-truncate'] !== undefined,
        };
        return '';
      },
      undo: () => { ctx().security().tacacsDefaults.directedRequest = undefined; return ''; },
    },
    {
      id: 'radius-server-retry-method-reorder',
      path: ['radius-server', 'retry', 'method', 'reorder'],
      description: 'Reorder RADIUS traffic retries among the server group',
      undoDescription: 'Do not reorder retries',
      modes: MODES, minPrivilege: 15,
      run: () => { ctx().security().radiusDefaults.retryReorder = true; return ''; },
      undo: () => { ctx().security().radiusDefaults.retryReorder = undefined; return ''; },
    },
    {
      id: 'radius-server-transaction-max-tries',
      path: ['radius-server', 'transaction', 'max-tries', {
        name: 'nombre', type: 'INT', range: [1, 2147483647],
        description: 'Total number of transmissions per transaction',
      }],
      description: 'Maximum number of transmissions per RADIUS transaction',
      modes: MODES, minPrivilege: 15,
      undoOmitsArguments: true,
      run: (_s, args) => { ctx().security().radiusDefaults.transactionMaxTries = Number(args.nombre); return ''; },
      undo: () => { ctx().security().radiusDefaults.transactionMaxTries = undefined; return ''; },
    },
    {
      id: 'radius-server-load-balance',
      path: ['radius-server', 'load-balance', 'method', 'least-outstanding'],
      description: 'Balance the global RADIUS server group by least outstanding transactions',
      modes: MODES, minPrivilege: 15,
      options: [
        {
          keyword: 'batch-size', description: 'Number of transactions assigned per batch',
          argument: { name: 'batch-size', type: 'INT', range: [1, 2147483647], description: 'Transactions per batch (default 25)' },
        },
        { keyword: 'ignore-preferred-server', description: 'Do not reuse the server of the AAA session' },
      ],
      run: (_s, args) => {
        ctx().security().radiusDefaults.loadBalance = {
          batchSize: args['batch-size'] !== undefined ? Number(args['batch-size']) : DEFAULT_LOAD_BALANCE_BATCH,
          ignorePreferredServer: args['ignore-preferred-server'] !== undefined,
        };
        return '';
      },
    },
    {
      id: 'radius-server-load-balance-no',
      path: ['radius-server', 'load-balance'],
      description: 'Balance the global RADIUS server group by least outstanding transactions',
      undoDescription: 'Disable RADIUS server load balancing',
      modes: MODES, minPrivilege: 15,
      existsOnlyNegated: true,
      run: () => { throw new CliIncomplete(); },
      undo: () => { ctx().security().radiusDefaults.loadBalance = undefined; return ''; },
    },
    domainStrippingSpec('radius-server-domain-stripping', 'radius-server', 'RADIUS',
      () => ctx().security().radiusStripping),
    domainStrippingSpec('tacacs-server-domain-stripping', 'tacacs-server', 'TACACS+',
      () => ctx().security().tacacsStripping),
    globalRadius('radius-server-auth-port', 'auth-port', RADIUS_RANGES['auth-port'],
      'UDP port for RADIUS authentication server', 'Port number',
      (n) => { ctx().security().radiusDefaults.authPort = n; },
      () => { ctx().security().radiusDefaults.authPort = undefined; }),
    globalRadius('radius-server-acct-port', 'acct-port', RADIUS_RANGES['acct-port'],
      'UDP port for RADIUS accounting server', 'Port number',
      (n) => { ctx().security().radiusDefaults.acctPort = n; },
      () => { ctx().security().radiusDefaults.acctPort = undefined; }),
    globalTacacs('tacacs-server-timeout', 'timeout', TACACS_RANGES.timeout,
      'Time to wait for a TACACS+ server to reply', 'Wait time in seconds',
      (n) => { ctx().security().tacacsDefaults.timeoutSec = n; },
      () => { ctx().security().tacacsDefaults.timeoutSec = undefined; }),
    globalTacacs('tacacs-server-port', 'port', TACACS_RANGES.port,
      'TCP port the TACACS+ servers listen on', 'Port number',
      (n) => { ctx().security().tacacsDefaults.port = n; },
      () => { ctx().security().tacacsDefaults.port = undefined; }),
  ];
}
