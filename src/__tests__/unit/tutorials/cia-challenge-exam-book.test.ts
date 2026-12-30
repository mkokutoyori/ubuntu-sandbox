/*
 * The CIA Challenge Exam book: its chapters are rendered from tutoriels/cia-challenge-exam-pour-les-cisa/sources, its questions from
 * sources/questions. Regenerate with UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/tutorials/cia-challenge-exam-book.test.ts
 *
 * Authority of the weights: CIA Challenge Exam Syllabus, effective June 2026 (theiia.org): A 20 %, B 15 %, C 20 %, D 25 %, E 20 %.
 */
import { describeExamBook } from '@/__tests__/support/examBook';

const WEIGHTS = { A: 30, B: 22, C: 30, D: 38, E: 30 };

describeExamBook({
  title: 'the CIA Challenge Exam book',
  folder: 'cia-challenge-exam-pour-les-cisa',
  mockExams: { 'examen-blanc': WEIGHTS, 'examen-blanc-2': WEIGHTS },
});
