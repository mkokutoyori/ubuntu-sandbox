/*
 * The CFA Level I book: its chapters are rendered from tutoriels/cfa-niveau-1-de-zero-a-heros/sources, its questions from
 * sources/questions, its numbers are computed and its Python listings executed on the way. Regenerate with
 * UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/tutorials/cfa-level-1-book.test.ts
 *
 * Authority of the weights: the 2027 Level I ranges CFA Institute publishes for 180 questions in two sessions of 90.
 */
import { describe, expect, it } from 'vitest';
import { describeExamBook } from '@/__tests__/support/examBook';
import * as merisier from '../../../../tutoriels/cfa-niveau-1-de-zero-a-heros/merisier';

const FIRST_SESSION = { E: 21, Q: 22, M: 13, C: 22, F: 12 };
const SECOND_SESSION = { A: 22, O: 22, D: 14, L: 13, P: 19 };

describeExamBook({
  title: 'the CFA Level I book',
  folder: 'cfa-niveau-1-de-zero-a-heros',
  mockExams: {
    'examen-1-seance-1': FIRST_SESSION, 'examen-1-seance-2': SECOND_SESSION,
    'examen-2-seance-1': FIRST_SESSION, 'examen-2-seance-2': SECOND_SESSION,
  },
  optionsPerQuestion: 3,
  shared: merisier,
});

describe('the accounts of Ateliers Merisier', () => {
  it.each([['2025', merisier.a], ['2026', merisier.b]])('balance in %s', (_, year) => {
    expect(year.assets).toBeCloseTo(year.liabilities + year.equity, 9);
  });

  it('explain the change in cash by the three kinds of flows', () => {
    expect(merisier.b.cash - merisier.a.cash).toBeCloseTo(merisier.cf.operating + merisier.cf.investing + merisier.cf.financing, 9);
  });
});
