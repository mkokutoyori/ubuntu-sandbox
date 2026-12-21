/**
 * Sonde : une etape coupee (`head`/`tail`) peut garder, au milieu de la
 * coupe, les lignes que le chapitre commente (`shows`), et une coupe d'une
 * seule ligne s'ecrit au singulier.
 *
 * Mesure avant le correctif : au chapitre 12 du livre RMAN, `DELETE
 * OBSOLETE` suivi de `YES` affiche 370 lignes. La coupe ne savait garder que
 * le debut et la fin : la reponse `YES` et la ligne `deleted datafile copy`,
 * que le texte commente, tombaient dans `[... 363 lignes omises ...]`, et la
 * banniere coupee donnait `[... 1 lignes omises ...]`.
 *
 * Discrimination (`git stash`) : 3 des 4 cas tombent avant le correctif.
 * Passe des deux cotes : le TEMOIN, une coupe sans `shows`, qui garde le
 * debut et la fin et compte les lignes omises comme avant.
 */
import { describe, it, expect } from 'vitest';
import { renderStep } from '@/labs/tutorial/render';
import type { TutorialRecord, TutorialStep } from '@/labs/tutorial/engine';

const OUTPUT = ['one', 'two', 'three', 'four', 'answer YES', 'six', 'seven', 'eight', 'nine', 'ten'].join('\n');

function rendered(step: Partial<TutorialStep>, output = OUTPUT): string[] {
  const record: TutorialRecord = {
    step: { id: 'cut', device: 'SRV-A', kind: 'rman', input: 'DELETE OBSOLETE;', expects: [], ...step },
    command: 'DELETE OBSOLETE;',
    output,
    parts: [{ command: 'DELETE OBSOLETE;', prompt: 'RMAN> ', output }],
    missing: [],
    forbidden: [],
  };
  return renderStep(record, {}).split('\n').slice(2, -1);
}

describe('a cut step keeps the lines it shows', () => {
  it('witness: without shows, the cut keeps the head and the tail and counts the rest', () => {
    expect(rendered({ head: 2, tail: 2 })).toEqual(['one', 'two', '[... 6 lignes omises ...]', 'nine', 'ten']);
  });

  it('keeps a line the step shows in the middle of the cut, with one omission on each side', () => {
    expect(rendered({ head: 2, tail: 2, shows: [/^answer /] })).toEqual(['one', 'two', '[... 2 lignes omises ...]', 'answer YES', '[... 3 lignes omises ...]', 'nine', 'ten']);
  });

  it('merges two shown lines that follow each other into one visible run', () => {
    expect(rendered({ head: 1, tail: 1, shows: [/^answer /, /^six$/] })).toEqual(['one', '[... 3 lignes omises ...]', 'answer YES', 'six', '[... 3 lignes omises ...]', 'ten']);
  });

  it('writes a single omitted line in the singular', () => {
    expect(rendered({ head: 0, tail: 2 }, ['a', 'b', 'c'].join('\n'))).toEqual(['[... 1 ligne omise ...]', 'b', 'c']);
  });
});
