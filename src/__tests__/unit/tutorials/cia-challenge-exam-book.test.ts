/*
 * The CIA Challenge Exam book: its chapters are rendered from tutoriels/cia-challenge-exam-pour-les-cisa/sources, its questions from
 * sources/questions. Regenerate with UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/tutorials/cia-challenge-exam-book.test.ts
 *
 * Authority of the weights: CIA Challenge Exam Syllabus, effective June 2026 (theiia.org): A 20 %, B 15 %, C 20 %, D 25 %, E 20 %.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OPTION_LETTERS, correctLetter, parseQuestionBank, withBalancedLetters } from '../../../../scripts/tutorial-pdf/exam/QuestionBank';
import { renderExamDirectives } from '../../../../scripts/tutorial-pdf/exam/renderQuestions';

const BOOK = join(process.cwd(), 'tutoriels/cia-challenge-exam-pour-les-cisa');
const SOURCES = join(BOOK, 'sources');
const BANKS = join(SOURCES, 'questions');
const MOCK_EXAM_WEIGHTS = { A: 30, B: 22, C: 30, D: 38, E: 30 } as const;

const readBank = (name: string): string => readFileSync(join(BANKS, `${name}.txt`), 'utf8');
const bankNames = readdirSync(BANKS).map((file) => file.replace(/\.txt$/, ''));
const chapters = readdirSync(SOURCES).filter((file) => file.endsWith('.md')).sort();
const allQuestions = bankNames.flatMap((name) => parseQuestionBank(readBank(name), name));

describe('the CIA Challenge Exam book', () => {
  it('ships every chapter as its source renders it', () => {
    for (const chapter of chapters) {
      const rendered = renderExamDirectives(readFileSync(join(SOURCES, chapter), 'utf8'), readBank);
      expect(rendered, chapter).not.toContain('{{');
      if (process.env.UPDATE_TUTORIAL === '1') writeFileSync(join(BOOK, 'rendu', chapter), rendered);
      expect(readFileSync(join(BOOK, 'rendu', chapter), 'utf8'), chapter).toBe(rendered);
    }
  });

  it('lists every chapter, and every figure it shows exists', () => {
    const book = JSON.parse(readFileSync(join(BOOK, 'book.json'), 'utf8')) as { chapters: string[] };
    expect(book.chapters).toEqual(chapters.map((chapter) => `rendu/${chapter}`));
    for (const chapter of chapters) {
      for (const [, figure] of readFileSync(join(SOURCES, chapter), 'utf8').matchAll(/<img src="([^"]+)"/g)) {
        expect(existsSync(join(BOOK, figure)), `${chapter}: ${figure}`).toBe(true);
      }
    }
  });

  it('uses every bank of questions, and asks each question once', () => {
    const text = chapters.map((chapter) => readFileSync(join(SOURCES, chapter), 'utf8')).join('\n');
    for (const name of bankNames) expect(text).toContain(`:${name}}}`);
    const stems = allQuestions.map((question) => question.stem);
    expect(new Set(stems).size).toBe(stems.length);
  });

  it('explains each option on its own, since the options are shuffled', () => {
    const leaning = allQuestions.flatMap((question) => question.options)
      .filter((option) => /^(Même (remarque|objection|erreur|faiblesse|défaut)|Idem|Same (remark|objection))|ci-dessus|réponse précédente/.test(option.rationale))
      .map((option) => option.rationale);
    expect(leaning).toEqual([]);
  });

  it('does not give the right answer away by its letter or by its length', () => {
    for (const name of bankNames) {
      const questions = withBalancedLetters(parseQuestionBank(readBank(name), name), name);
      const counts = OPTION_LETTERS.map((letter) => questions.filter((question) => correctLetter(question) === letter).length);
      expect(Math.max(...counts) - Math.min(...counts), name).toBeLessThanOrEqual(1);
    }
    const longestIsRight = allQuestions.filter((question) => {
      const longest = Math.max(...question.options.map((option) => option.text.length));
      return question.options.find((option) => option.correct)!.text.length === longest;
    });
    expect(longestIsRight.length / allQuestions.length).toBeLessThan(0.4);
  });

  it.each(['examen-blanc', 'examen-blanc-2'])('weighs the mock exam %s as the syllabus does', (bank) => {
    const questions = parseQuestionBank(readBank(bank), bank);
    const counts = Object.fromEntries(Object.keys(MOCK_EXAM_WEIGHTS)
      .map((section) => [section, questions.filter((question) => question.topic.startsWith(section)).length]));
    expect(counts).toEqual(MOCK_EXAM_WEIGHTS);
  });
});
