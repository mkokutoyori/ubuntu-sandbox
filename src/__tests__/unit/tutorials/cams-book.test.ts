/*
 * The CAMS book: its chapters are rendered from tutoriels/cams-de-zero-a-heros/sources, its questions from sources/questions.
 * Regenerate with UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/tutorials/cams-book.test.ts
 *
 * Authority of the weights: concordant third-party guides to the exam redesigned in 2025 (acams.org refuses automated reading):
 * risks and methods 30 %, global frameworks and governance 20 %, compliance program 30 %, tools and technologies 20 %.
 */
import { describeExamBook } from '@/__tests__/support/examBook';

const WEIGHTS = { A: 36, B: 24, C: 36, D: 24 };

describeExamBook({
  title: 'the CAMS book',
  folder: 'cams-de-zero-a-heros',
  mockExams: { 'examen-1': WEIGHTS, 'examen-2': WEIGHTS },
});
