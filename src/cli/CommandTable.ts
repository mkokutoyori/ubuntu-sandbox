import {
  ARGUMENT_TYPES,
  isArgumentSpec,
  type ArgumentSpec, argumentAccepts,
} from './ArgumentTypes';
import type { CliSession } from './CliSession';
import { sharedEmptyMap } from '@/lib/sharedEmptyMap';
import { subtreeReachable } from './CommandParser';
import type { OptionSpec } from './OptionBag';

export type CommandStep = string | ArgumentSpec;

/**
 * Ce qu'on demande a une commande : peut-on l'EXECUTER, ou doit-on la
 * PROPOSER ?
 *
 * `hidden` distingue les deux. Une commande cachee s'execute et ne se
 * propose pas — c'est ce que le trie exprimait par son filtre de
 * completion, et le champ existait au socle sans que personne ne le
 * lise. `modeStrict` refuse les modes ANCETRES, que l'execution admet.
 */
export interface ReachabilityOptions {
  readonly modeStrict?: boolean;
  readonly forHelp?: boolean;
}

export type CommandHandler = (
  session: CliSession,
  args: Readonly<Record<string, string>>,
) => string | Promise<string>;

export interface CommandSpec {
  readonly id: string;
  readonly path: readonly CommandStep[];
  readonly description: string;
  readonly modes: readonly string[];
  readonly enters?: string;
  readonly contextField?: string;
  readonly contextFrom?: string;
  readonly minPrivilege: number;
  readonly run: CommandHandler;
  readonly undo?: CommandHandler;
  readonly hidden?: boolean;
  /**
   * Les mots-cles facultatifs que cette commande accepte APRES son
   * chemin, dans n'importe quel ordre et au plus une fois chacun.
   *
   * Le chemin dit une SEQUENCE ; beaucoup de commandes d'IOS n'en sont
   * pas une. Voir `OptionBag.ts`, qui porte la regle et que l'analyse
   * comme l'aide lisent.
   */
  readonly options?: readonly OptionSpec[];
  /**
   * Ce que le CONTEXTE autorise, quand le mode ne suffit pas a le dire.
   *
   * `parity` existe sur une ligne console et pas sur une vty : ce n'est
   * ni un mode different ni un niveau different, c'est la ligne
   * selectionnee. Le predicat est consulte par l'aide ET par
   * l'execution, sans quoi `?` cacherait une commande que la machine
   * accepte — ou l'inverse.
   */
  readonly reachableWhen?: (session: CliSession) => boolean;
  readonly existsOnlyNegated?: boolean;
  readonly requiresOneOption?: boolean;
  readonly undoDescription?: string;
  /**
   * La NEGATION exige un mot de plus, la forme positive non.
   *
   * `bfd` seul s'ecrit et se comprend ; `no bfd` seul n'existe pas —
   * seule `no bfd echo` se defait. Sans cette nuance, `no bfd ?`
   * annoncait `<cr>` pour une frappe que la meme machine declare
   * incomplete, l'aide lisant la forme POSITIVE pour repondre a la
   * negative.
   */
  readonly undoRequiresArgument?: boolean;
  /**
   * La NEGATION se passe des places que la forme positive EXIGE.
   *
   * `no aaa session-id` retablit le defaut sans nommer de valeur, la
   * ou `aaa session-id` seul est incomplet. Sans cette nuance il
   * fallait declarer la place facultative et refuser dans le
   * gestionnaire — donc `?` annoncait `<cr>` pour une frappe refusee.
   */
  readonly undoOmitsArguments?: boolean;
}

export class DuplicateCommandError extends Error {
  constructor(readonly path: string) {
    super(`command already declared: ${path}`);
    this.name = 'DuplicateCommandError';
  }
}

export class UnknownArgumentTypeError extends Error {
  constructor(readonly type: string) {
    super(`unknown argument type: ${type}`);
    this.name = 'UnknownArgumentTypeError';
  }
}

export class EmptyCommandPathError extends Error {
  constructor(readonly id: string) {
    super(`command '${id}' declares no path`);
    this.name = 'EmptyCommandPathError';
  }
}

export interface TreeNode {
  readonly keyword?: string;
  readonly argument?: ArgumentSpec;
  children: Map<string, TreeNode>;
  /**
   * Les places d'argument de ce noeud, une par MODE.
   *
   * Deux modes qui nomment la meme commande ne lui donnent pas
   * forcement le meme argument : `dns-server` prend une adresse IPv4
   * dans un pool DHCP et une adresse IPv6 dans un pool DHCPv6. Une
   * place unique faisait gagner la premiere declaree, en silence.
   */
  argumentChildren: TreeNode[];
  modesInSubtree?: Set<string>;
  /**
   * Les commandes posees a cette place, une par MODE.
   *
   * Un noeud n'en portait qu'une, et deux modes ne pouvaient donc pas
   * nommer la meme commande — or IOS le fait partout (`description`,
   * `option`, `shutdown` existent dans dix sous-modes). Le mode
   * departage a la lecture ; deux declarations qui partagent un mode
   * restent un doublon et sont refusees.
   */
  specs: CommandSpec[];
  /**
   * Les commandes que ce noeud ne sert QUE niees.
   *
   * `aaa session-id common` exige sa valeur, `no aaa session-id` s'en
   * passe — et le socle ne savait dire que l'un des deux. Declarer la
   * place FACULTATIVE faisait annoncer `<cr>` par `?` pour une frappe
   * que la meme machine refuse ; la declarer EXIGEE rendait la negation
   * incomplete. Elles sont posees ici, donc `specAt` ne les voit pas et
   * l'aide reste juste, tandis que l'analyse d'un `no` les trouve.
   */
  undoOnlySpecs: CommandSpec[];
  /**
   * Ce que `?` ecrit d'un noeud qui n'est PAS une commande.
   *
   * Sans elle, un noeud intermediaire herite de la description de son
   * premier descendant : `config ?` annoncait « Configure IPv4
   * addresses. » pour le mot `config`, c'est-a-dire la description
   * d'UNE des branches pour le nom de TOUTES. L'heritage reste le
   * defaut — il convient quand la branche est unique — et cette
   * legende le remplace quand le noeud merite le sien.
   */
  legend?: string;
  /**
   * La legende que ce noeud porte DANS UN MODE, quand elle en depend.
   *
   * `authentication` nomme une methode dans une politique ISAKMP et une
   * paire local/remote dans un profil IKEv2 ; une legende unique par
   * chemin aurait donne les mots de l'un a l'autre — exactement le
   * defaut que `specAt` avait deja ferme pour les commandes.
   */
  legendsByMode?: Map<string, string>;
}

const NO_CHILDREN = sharedEmptyMap<string, TreeNode>('a node owns its table before it holds a word');
const NO_NODES: TreeNode[] = [];
const NO_SPECS: CommandSpec[] = [];
Object.freeze(NO_NODES);
Object.freeze(NO_SPECS);

function newNode(keyword?: string, argument?: ArgumentSpec): TreeNode {
  return {
    keyword, argument, children: NO_CHILDREN,
    argumentChildren: NO_NODES, specs: NO_SPECS, undoOnlySpecs: NO_SPECS,
    modesInSubtree: undefined,
  };
}

/**
 * Ce qui fait que deux declarations designent LA MEME place.
 *
 * Le type et le nom n'y suffisent pas : `redistribute <protocole>`
 * existe sous OSPFv2 et sous OSPFv3, meme nom et meme type, et les
 * protocoles admis n'y sont pas les memes. Les partager donnait a
 * l'OSPFv3 les cinq protocoles de l'OSPFv2 — une place qui annonce et
 * accepte ce que sa commande refuse, sans qu'aucune erreur le dise.
 */
function sameKeywords(left: ArgumentSpec['values'], right: ArgumentSpec['values']): boolean {
  if (left === right) return true;
  const kept = left ?? [];
  const other = right ?? [];
  return kept.length === other.length && kept.every((value, index) => value.keyword === other[index].keyword);
}

function samePlace(left: ArgumentSpec, right: ArgumentSpec): boolean {
  return left === right || (left.type === right.type && left.name === right.name
    && (left.description ?? '') === (right.description ?? '')
    && (left.optional === true) === (right.optional === true)
    && (left.literal ?? '') === (right.literal ?? '')
    && (left.pattern?.source ?? '') === (right.pattern?.source ?? '')
    && left.range?.[0] === right.range?.[0] && left.range?.[1] === right.range?.[1]
    && sameKeywords(left.values, right.values) && sameKeywords(left.alternatives, right.alternatives));
}

export interface LiveValuesPort {
  candidatesFor(context: {
    readonly path: readonly string[];
    readonly paramType: string | null;
    readonly partial: string;
  }): readonly string[];
  /**
   * La plage qu'une place annonce, quand elle depend de l'ETAT.
   *
   * Le groupe HSRP vaut 0-255 en version 1 et 0-4095 en version 2 : une
   * declaration est ecrite une fois pour toutes et ne peut pas le dire.
   * Le port est le MEME que celui des valeurs vivantes, et il repond
   * deja cette question au trie — en ouvrir un second ferait deux
   * reponses a « quelle plage ? » sur une seule machine.
   */
  rangeFor?(context: {
    readonly path: readonly string[];
    readonly paramType: string | null;
    readonly partial: string;
  }): readonly [number, number] | null;
}

export interface AuthorizationPort {
  authorizes(commandText: string, defaultLevel: number, session: CliSession): boolean;
}

export class CommandTable {
  private readonly root: TreeNode = newNode();
  private readonly declarees: CommandSpec[] = [];
  private readonly privilegeOverrides = new Map<string, number>();
  private authorization: AuthorizationPort | null = null;
  private liveValues: LiveValuesPort | null = null;

  declare(spec: CommandSpec): void {
    if (spec.path.length === 0) throw new EmptyCommandPathError(spec.id);

    let node = this.root;
    for (const step of spec.path) {
      if (isArgumentSpec(step) && step.optional) this.poser(node, spec);
      else if (isArgumentSpec(step) && spec.undoOmitsArguments) {
        if (node.undoOnlySpecs === NO_SPECS) node.undoOnlySpecs = [spec];
        else node.undoOnlySpecs.push(spec);
      }
      node = isArgumentSpec(step)
        ? this.descendArgument(node, step)
        : this.descendKeyword(node, step);
    }

    this.poser(node, spec, () => pathText(spec.path));
    this.declarees.push(spec);
  }

  private poser(node: TreeNode, spec: CommandSpec, chemin?: () => string): void {
    const rival = node.specs.find(
      autre => autre.modes.some(mode => spec.modes.includes(mode)));
    if (rival) {
      if (chemin === undefined) return;
      throw new DuplicateCommandError(chemin());
    }
    if (node.specs === NO_SPECS) node.specs = [spec];
    else node.specs.push(spec);
  }

  /** La place d'argument de ce noeud pour CETTE session, s'il y en a une. */
  argumentAt(
    node: TreeNode, session: CliSession, options?: ReachabilityOptions, token?: string,
  ): TreeNode | undefined {
    const places = this.argumentsAt(node, session, options);
    const accepting = token === undefined || places.length < 2 ? undefined
      : places.find(place => place.argument !== undefined && argumentAccepts(place.argument, token));
    return accepting ?? places[0];
  }

  argumentsAt(node: TreeNode, session: CliSession, options?: ReachabilityOptions): readonly TreeNode[] {
    if (node.argumentChildren.length === 0) return NO_NODES;
    const own = node.argumentChildren.filter(
      place => subtreeReachable(place, this, session, { ...options, modeStrict: true }));
    return own.length > 0 ? own : node.argumentChildren.filter(
      place => subtreeReachable(place, this, session, options ?? {}));
  }

  specToRun(node: TreeNode, session: CliSession, negated: boolean): CommandSpec | undefined {
    const spec = this.specAt(node, session);
    if (!negated || spec?.modes.includes(session.mode)) return spec;
    const undone = this.undoOnlySpecAt(node, session);
    return undone?.modes.includes(session.mode) ? undone : spec ?? undone;
  }

  /** La commande que ce noeud ne sert que niee, pour CETTE session. */
  undoOnlySpecAt(
    node: TreeNode, session: CliSession, options?: ReachabilityOptions,
  ): CommandSpec | undefined {
    return this.ownModeFirst(node.undoOnlySpecs.filter(spec => options === undefined
      ? this.admetLeMode(spec, session)
      : this.isReachable(spec, session, options)), session);
  }

  /** La commande de ce noeud pour CETTE session, s'il y en a une. */
  specAt(
    node: TreeNode, session: CliSession, options?: ReachabilityOptions,
  ): CommandSpec | undefined {
    return this.ownModeFirst(node.specs.filter(spec => options === undefined
      ? this.admetLeMode(spec, session)
      : this.isReachable(spec, session, options)), session);
  }

  private ownModeFirst(
    candidates: readonly CommandSpec[], session: CliSession,
  ): CommandSpec | undefined {
    return candidates.find(spec => spec.modes.includes(session.mode)) ?? candidates[0];
  }

  private descendKeyword(node: TreeNode, keyword: string): TreeNode {
    const existing = node.children.get(keyword);
    if (existing) return existing;

    const created = newNode(keyword);
    if (node.children === NO_CHILDREN) node.children = new Map();
    node.children.set(keyword, created);
    return created;
  }

  private descendArgument(node: TreeNode, argument: ArgumentSpec): TreeNode {
    if (!(argument.type in ARGUMENT_TYPES)) {
      throw new UnknownArgumentTypeError(argument.type);
    }
    const existant = node.argumentChildren.find(
      enfant => enfant.argument !== undefined && samePlace(enfant.argument, argument));
    if (existant) return existant;
    const cree = newNode(undefined, argument);
    if (node.argumentChildren === NO_NODES) node.argumentChildren = [cree];
    else node.argumentChildren.push(cree);
    return cree;
  }

  rootNode(): TreeNode { return this.root; }

  describePath(
    path: readonly string[], legend: string, modes?: readonly string[],
  ): void {
    let node = this.root;
    for (const keyword of path) node = this.descendKeyword(node, keyword);
    if (modes === undefined) {
      node.legend = legend;
      return;
    }
    node.legendsByMode ??= new Map();
    for (const mode of modes) node.legendsByMode.set(mode, legend);
  }

  /** La legende de ce noeud pour CETTE session, s'il en a une. */
  legendAt(node: TreeNode, session: CliSession): string | undefined {
    const propre = node.legendsByMode;
    if (propre) {
      const ici = propre.get(session.mode);
      if (ici !== undefined) return ici;
      for (const mode of session.configAncestors()) {
        const herite = propre.get(mode);
        if (herite !== undefined) return herite;
      }
    }
    return node.legend;
  }

  specs(): readonly CommandSpec[] { return this.declarees; }

  byIdentifier(id: string): CommandSpec | undefined {
    return this.declarees.find(spec => spec.id === id);
  }

  setPrivilegeOverride(path: readonly string[], level: number): void {
    this.privilegeOverrides.set(path.join(' '), level);
  }

  clearPrivilegeOverride(path: readonly string[]): void {
    this.privilegeOverrides.delete(path.join(' '));
  }

  requiredPrivilege(spec: CommandSpec): number {
    const keywords = spec.path.filter((step): step is string => !isArgumentSpec(step));
    return this.privilegeOverrides.get(keywords.join(' ')) ?? spec.minPrivilege;
  }

  attachAuthorization(port: AuthorizationPort | null): void {
    this.authorization = port;
  }

  attachLiveValues(port: LiveValuesPort | null): void {
    this.liveValues = port;
  }

  liveValuesFor(
    path: readonly string[], argument: ArgumentSpec, partial: string,
  ): readonly string[] {
    if (!this.liveValues) return [];
    return this.liveValues.candidatesFor({ path, paramType: argument.type, partial });
  }

  sessionRangeFor(
    path: readonly string[], argument: ArgumentSpec,
  ): readonly [number, number] | null {
    return this.liveValues?.rangeFor?.(
      { path, paramType: argument.type, partial: '' }) ?? null;
  }

  isReachable(
    spec: CommandSpec, session: CliSession, options: ReachabilityOptions = {},
  ): boolean {
    if (options.forHelp && spec.hidden) return false;
    if (spec.reachableWhen && !spec.reachableWhen(session)) return false;
    if (options.modeStrict ? !spec.modes.includes(session.mode)
      : !this.modeAdmits(spec, session)) return false;

    const required = this.requiredPrivilege(spec);
    if (this.authorization) {
      return this.authorization.authorizes(pathTextOf(spec), required, session);
    }
    return session.privilegeLevel >= required;
  }

  admetLeMode(spec: CommandSpec, session: CliSession): boolean {
    return this.modeAdmits(spec, session);
  }

  private modeAdmits(spec: CommandSpec, session: CliSession): boolean {
    if (spec.modes.includes(session.mode)) return true;
    return session.configAncestors().some(mode => spec.modes.includes(mode));
  }

  childKeywordsOf(path: readonly string[]): readonly string[] {
    let node: TreeNode | undefined = this.root;
    for (const keyword of path) {
      node = node?.children.get(keyword);
      if (!node) return [];
    }
    return [...node.children.keys()];
  }
}

export function pathTextOf(spec: CommandSpec): string {
  return spec.path.filter((step): step is string => !isArgumentSpec(step)).join(' ');
}

function pathText(path: readonly CommandStep[]): string {
  return path.map(step => (isArgumentSpec(step) ? `<${step.name}>` : step)).join(' ');
}
