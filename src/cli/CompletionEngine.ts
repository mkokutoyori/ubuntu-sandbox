import { argumentAccepts, argumentSuggestions, argumentCompletableValues, formTail } from './ArgumentTypes';
import type { ArgumentSpec } from './ArgumentTypes';
import type { CliSession } from './CliSession';
import type { CommandTable, TreeNode } from './CommandTable';
import { subtreeReachable, tokenize, tokenizeWithPositions, uniqueChild } from './CommandParser';
import { pendingOptionArgument, remainingOptions, placeCedeAuSac } from './OptionBag';

export type CompletionTrigger = 'TAB' | 'QUESTION_MARK';

export interface Suggestion {
  readonly value: string;
  readonly description: string;
  readonly isArgument: boolean;
  readonly completable?: boolean;
}

export interface CompletionResult {
  readonly suggestions: readonly Suggestion[];
  readonly completion?: string;
}

export interface Cursor {
  readonly node: TreeNode;
  readonly prefix: string;
  readonly resolved: boolean;
  readonly path: readonly string[];
  readonly restWords: readonly string[];
  /**
   * Les mots deja tapes dans le SAC D'OPTIONS de la commande atteinte.
   *
   * Sans eux, l'aide reproposerait une option que la meme frappe vient
   * de donner, et ne saurait pas qu'une valeur est attendue.
   */
  readonly optionWords?: readonly string[];
}

export function locateCursor(
  table: CommandTable, input: string, session: CliSession,
): Cursor {
  const decoupe = tokenizeWithPositions(input);
  const endsWithSpace = /\s$/.test(input) && !decoupe.unterminated;
  const tokens = decoupe.tokens;
  const walked = endsWithSpace ? tokens : tokens.slice(0, -1);
  const lastToken = endsWithSpace ? '' : (tokens[tokens.length - 1] ?? '');
  const prefix = decoupe.unterminated && lastToken.startsWith('"') ? lastToken.slice(1) : lastToken;

  let node = table.rootNode();
  const path: string[] = [];
  for (let i = 0; i < walked.length; i++) {
    const token = walked[i];
    const child = uniqueChild(node, token, table, session);
    if (child) {
      node = child;
      if (child.keyword) path.push(child.keyword.toLowerCase());
      continue;
    }

    const argument = table.argumentAt(node, session, AIDE, token);
    const porteur = table.specAt(node, session, AIDE);
    if (argument?.argument?.type === 'REST'
      && argumentAccepts(argument.argument, token)) {
      return { node: argument, prefix, resolved: true, path, restWords: walked.slice(i) };
    }
    if (argument?.argument && argumentAccepts(argument.argument, token)
      && !placeCedeAuSac(argument.argument, token, porteur?.options)) {
      node = argument;
      continue;
    }
    // La commande atteinte porte-t-elle un sac d'options ? Alors la
    // suite de la frappe en est faite, et le curseur y reste.
    if (porteur?.options) {
      return {
        node, prefix, resolved: true, path, restWords: [],
        optionWords: walked.slice(i),
      };
    }
    return { node, prefix, resolved: false, path, restWords: [] };
  }
  return { node, prefix, resolved: true, path, restWords: [], optionWords: [] };
}

export function complete(
  table: CommandTable, input: string, session: CliSession, trigger: CompletionTrigger,
): CompletionResult {
  const cursor = locateCursor(table, input, session);
  if (!cursor.resolved) return { suggestions: [] };

  const suggestions = suggestionsAt(cursor, table, session, trigger);
  if (trigger === 'QUESTION_MARK') return { suggestions };

  const words = suggestions.filter(s => !s.isArgument || s.completable === true);
  return {
    suggestions,
    completion: words.length === 1 ? words[0].value : undefined,
  };
}

const AIDE = { modeStrict: true, forHelp: true } as const;

function sansLesFormesDejaTapees(
  argument: ArgumentSpec, restWords: readonly string[],
): ArgumentSpec {
  if (!argument.alternatives || restWords.length === 0) return argument;
  if (argument.leadingOnly) return { ...argument, alternatives: undefined };
  const tapes = new Set(restWords.map(mot => mot.toLowerCase()));
  return {
    ...argument,
    alternatives: argument.alternatives.filter(
      forme => !tapes.has(forme.keyword.toLowerCase())),
  };
}

function suggestionsAt(
  cursor: Cursor, table: CommandTable, session: CliSession, trigger: CompletionTrigger,
): Suggestion[] {
  const lowered = cursor.prefix.toLowerCase();
  const out: Suggestion[] = [];

  for (const child of cursor.node.children.values()) {
    if (child.keyword === undefined) continue;
    if (!child.keyword.toLowerCase().startsWith(lowered)) continue;
    if (!subtreeReachable(child, table, session, AIDE)) continue;

    out.push({
      value: child.keyword,
      description: describe(child, table, session),
      isArgument: false,
    });
  }

  /*
   * Le SAC D'OPTIONS de la commande atteinte : ce qui reste a proposer,
   * ou la VALEUR qu'une option deja tapee attend. Les deux questions
   * sont posees au meme module que l'analyse consulte, sans quoi `?`
   * offrirait une option que la commande refuse comme doublon.
   */
  const sac = table.specAt(cursor.node, session, AIDE)?.options;
  const enAttente = sac
    ? pendingOptionArgument(sac, cursor.optionWords ?? []) : undefined;
  if (sac && !enAttente) {
    for (const option of remainingOptions(sac, cursor.optionWords ?? [])) {
      if (!option.keyword.toLowerCase().startsWith(lowered)) continue;
      out.push({
        value: option.keyword, description: option.description, isArgument: false,
      });
    }
  }

  /*
   * Une place DECLAREE est derriere nous des que le sac a commence :
   * `permit icmp any any ttl lt 255 ?` reproposait le type de message
   * ICMP, qui precede les options et que la meme frappe refuse ensuite.
   */
  const sacCommence = (cursor.optionWords?.length ?? 0) > 0;
  const queue = cursor.node.argument?.type === 'REST'
    ? formTail(cursor.node.argument, cursor.restWords) : undefined;
  const declaree = enAttente ?? (cursor.node.argument?.type === 'REST'
    ? (queue ? (queue.kind === 'pending' ? queue.place : undefined)
      : sansLesFormesDejaTapees(cursor.node.argument, cursor.restWords))
    : (sacCommence ? undefined : table.argumentAt(cursor.node, session, AIDE)?.argument));
  /*
   * Une plage qui depend de l'etat est LUE, pas recopiee : sans cela
   * `standby ?` annoncait <0-4095> sur une interface en version 1, ou la
   * meme machine refuse 256.
   */
  const vivante = declaree ? table.sessionRangeFor(cursor.path, declaree) : null;
  const argument = declaree && vivante
    ? { ...declaree, range: vivante } : declaree;
  if (argument && trigger === 'QUESTION_MARK'
    && (argument.values || argument.alternatives || argument.tabSuggestions
      || cursor.prefix.length === 0)) {
    for (const suggestion of argumentSuggestions(argument)) {
      if (!suggestion.keyword.toLowerCase().startsWith(lowered)) continue;
      out.push({
        value: suggestion.keyword, description: suggestion.description, isArgument: true,
      });
    }
  }

  if (argument && trigger === 'QUESTION_MARK' && cursor.prefix.length === 0) {
    for (const place of table.argumentsAt(cursor.node, session, AIDE)) {
      if (place.argument === undefined) continue;
      for (const { keyword, description } of argumentSuggestions(place.argument)) {
        if (!out.some(known => known.value === keyword)) out.push({ value: keyword, description, isArgument: true });
      }
    }
  }

  if (argument && trigger === 'TAB') {
    for (const suggestion of argumentCompletableValues(argument)) {
      if (!suggestion.keyword.toLowerCase().startsWith(lowered)) continue;
      out.push({
        value: suggestion.keyword, description: suggestion.description,
        isArgument: true, completable: true,
      });
    }
  }

  /*
   * `?` liste les valeurs VIVANTES lui aussi, et pas seulement la
   * tabulation : sur une frappe deja commencee, `ip access-group MAV ?`
   * doit nommer la liste `MAVIE` que la machine porte, comme le trie le
   * faisait avant que la famille passe au socle. Sur une place VIDE, en
   * revanche, `?` annonce le TYPE attendu et rien d'autre — un vrai IOS
   * n'y deverse pas l'inventaire de la machine.
   */
  const valeursVivantes = trigger === 'TAB'
    || (trigger === 'QUESTION_MARK' && cursor.prefix.length > 0);
  if (argument && valeursVivantes) {
    /*
     * Une FORME declaree qui correspond deja a la frappe l'emporte sur
     * les valeurs vivantes qui la prolongent : `interface Fa` ecrit
     * `FastEthernet` d'un coup, comme une vraie machine, et ce n'est
     * qu'une fois le type ecrit que `interface FastEthernet0/` propose
     * les ports. Melanger les deux rendait neuf candidats la ou il n'y a
     * qu'un mot a completer, donc la tabulation n'ecrivait plus rien.
     */
    const formesEnCours = argumentCompletableValues(argument)
      .map(forme => forme.keyword)
      .filter(mot => mot.toLowerCase().startsWith(lowered));
    const prolongeUneForme = (valeur: string): boolean =>
      formesEnCours.some(forme => valeur.length > forme.length
        && valeur.toLowerCase().startsWith(forme.toLowerCase()));

    for (const valeur of table.liveValuesFor(cursor.path, argument, cursor.prefix)) {
      if (!valeur.toLowerCase().startsWith(lowered)) continue;
      if (prolongeUneForme(valeur)) continue;
      if (out.some(suggestion => suggestion.value === valeur)) continue;
      out.push({
        value: valeur, description: '', isArgument: true, completable: true,
      });
    }
  }

  /*
   * Une option a qui il MANQUE sa valeur ne laisse pas valider :
   * `permit ip any any ttl ?` promettait `<cr>` pour une frappe que la
   * meme machine declare incomplete.
   */
  const ici = table.specAt(cursor.node, session, AIDE);
  const restePartiel = cursor.node.argument?.type === 'REST'
    ? (cursor.node.argument.restMinWords ?? 0) > cursor.restWords.length
      || cursor.node.argument.restCompletePattern?.test(cursor.restWords.join(' ')) === false
    : argument?.type === 'REST' && (argument.restMinWords ?? 0) > 0;
  if (trigger === 'QUESTION_MARK' && ici && cursor.prefix.length === 0
    && !enAttente && !restePartiel && queue?.kind !== 'pending' && !ici.existsOnlyNegated && !ici.requiresOneOption) {
    out.push({ value: '<cr>', description: '', isArgument: true });
  }

  return out.sort((left, right) => left.value.localeCompare(right.value));
}

function describe(node: TreeNode, table: CommandTable, session: CliSession): string {
  const legende = table.legendAt(node, session);
  if (legende) return legende;
  // La description suit le MODE : deux modes qui nomment la meme
  // commande ne la decrivent pas pareil, et prendre la premiere
  // declaree faisait decrire un pool DHCPv6 par les mots du pool IPv4.
  const ici = table.specAt(node, session, AIDE);
  if (ici) return ici.description;

  for (const child of node.children.values()) {
    if (!subtreeReachable(child, table, session, AIDE)) continue;
    const inherited = describe(child, table, session);
    if (inherited) return inherited;
  }
  const place = table.argumentAt(node, session, AIDE);
  if (place) {
    const herite = describe(place, table, session);
    if (herite) return herite;
  }
  if (node.specs.length > 0) return node.specs[0].description;
  return node.argumentChildren[0]
    ? describe(node.argumentChildren[0], table, session) : '';
}
