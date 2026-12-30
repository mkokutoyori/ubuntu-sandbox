/*
 * The FRM Part I book: its chapters are rendered from tutoriels/frm-part-1-de-zero-a-heros/sources, its questions from
 * sources/questions, and its numbers are computed on the way. Regenerate with
 * UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/tutorials/frm-part-1-book.test.ts
 *
 * Authority of the weights: the four domains GARP publishes for the FRM Exam Part I, 20 %, 20 %, 30 % and 30 % of 100 questions.
 */
import { describeExamBook } from '@/__tests__/support/examBook';

const WEIGHTS = { F: 20, Q: 20, M: 30, V: 30 };

describeExamBook({
  title: 'the FRM Part I book',
  folder: 'frm-part-1-de-zero-a-heros',
  mockExams: { 'examen-blanc': WEIGHTS, 'second-examen-blanc': WEIGHTS },
});
