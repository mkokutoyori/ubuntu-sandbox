import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Scope } from '../../../scripts/tutorial-pdf/exam/calculations';
import { OPTION_LETTERS, correctLetters, hasSeveralAnswers, parseQuestionBank, withBalancedLetters } from '../../../scripts/tutorial-pdf/exam/QuestionBank';
import { renderExamDirectives } from '../../../scripts/tutorial-pdf/exam/renderQuestions';

export interface ExamBook {
  readonly title: string;
  readonly folder: string;
  readonly mockExams: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly optionsPerQuestion?: number;
  readonly shared?: Scope;
}

export function describeExamBook({ title, folder, mockExams, optionsPerQuestion = OPTION_LETTERS.length, shared = {} }: ExamBook): void {
  const book = join(process.cwd(), 'tutoriels', folder);
  const sources = join(book, 'sources');
  const banks = join(sources, 'questions');
  const readBank = (name: string): string => readFileSync(join(banks, `${name}.txt`), 'utf8');
  const bankNames = readdirSync(banks).map((file) => file.replace(/\.txt$/, ''));
  const chapters = readdirSync(sources).filter((file) => file.endsWith('.md')).sort();
  const questionsOf = (name: string) => parseQuestionBank(readBank(name), name, 'fr', shared);
  const allQuestions = bankNames.flatMap(questionsOf);
  const letters = OPTION_LETTERS.slice(0, optionsPerQuestion);

  describe(title, () => {
    it('ships every chapter as its source renders it', () => {
      for (const chapter of chapters) {
        const rendered = renderExamDirectives(readFileSync(join(sources, chapter), 'utf8'), readBank, shared);
        expect(rendered, chapter).not.toContain('{{');
        expect(rendered.split('\n').filter((line) => !line.includes('$') && /e\^\([^^]* [^^]*\^/.test(line)), chapter).toEqual([]);
        if (process.env.UPDATE_TUTORIAL === '1') writeFileSync(join(book, 'rendu', chapter), rendered);
        expect(readFileSync(join(book, 'rendu', chapter), 'utf8'), chapter).toBe(rendered);
      }
    });

    it('lists every chapter, and every figure it shows exists', () => {
      const listed = JSON.parse(readFileSync(join(book, 'book.json'), 'utf8')) as { chapters: string[] };
      expect(listed.chapters).toEqual(chapters.map((chapter) => `rendu/${chapter}`));
      for (const chapter of chapters) {
        for (const [, figure] of readFileSync(join(sources, chapter), 'utf8').matchAll(/<img src="([^"]+)"/g)) {
          expect(existsSync(join(book, figure)), `${chapter}: ${figure}`).toBe(true);
        }
      }
    });

    it('draws figures a browser can parse', () => {
      for (const figure of readdirSync(join(book, 'figures')).filter((file) => file.endsWith('.svg'))) {
        for (const [tag] of readFileSync(join(book, 'figures', figure), 'utf8').matchAll(/<\w[^>]*>/g)) {
          const attributes = [...tag.matchAll(/\s([\w:-]+)="/g)].map(([, name]) => name);
          expect(new Set(attributes).size, `${figure}: ${tag}`).toBe(attributes.length);
        }
      }
    });

    it('uses every bank of questions, and asks each question once', () => {
      const text = chapters.map((chapter) => readFileSync(join(sources, chapter), 'utf8')).join('\n');
      for (const name of bankNames) expect(text).toContain(`:${name}}}`);
      const stems = allQuestions.map((question) => question.stem);
      expect(new Set(stems).size).toBe(stems.length);
    });

    it('offers the number of options of the real exam', () => {
      expect(allQuestions.filter((question) => question.options.length !== optionsPerQuestion).map((question) => question.stem)).toEqual([]);
    });

    it('explains each option on its own, since the options are shuffled', () => {
      const leaning = allQuestions.flatMap((question) => question.options)
        .filter((option) => /^(Même (remarque|objection|erreur|faiblesse|défaut)|Idem|Same (remark|objection))|ci-dessus|réponse précédente/.test(option.rationale))
        .map((option) => option.rationale);
      expect(leaning).toEqual([]);
    });

    it('does not give the right answer away by its letter or by its length', () => {
      for (const name of bankNames) {
        const questions = withBalancedLetters(questionsOf(name), name);
        const single = questions.filter((question) => !hasSeveralAnswers(question)).flatMap(correctLetters);
        const counts = letters.map((letter) => single.filter((drawn) => drawn === letter).length);
        expect(Math.max(...counts) - Math.min(...counts), name).toBeLessThanOrEqual(1);
      }
      const drills = bankNames.filter((name) => questionsOf(name).length < optionsPerQuestion);
      const drillLetters = drills.flatMap((name) => withBalancedLetters(questionsOf(name), name)
        .filter((question) => !hasSeveralAnswers(question)).flatMap(correctLetters));
      const mostFrequent = Math.max(...letters.map((letter) => drillLetters.filter((drawn) => drawn === letter).length));
      expect(mostFrequent / Math.max(1, drillLetters.length)).toBeLessThanOrEqual(2 / optionsPerQuestion);
      const inWords = allQuestions.filter((question) => !hasSeveralAnswers(question) && question.options.some((option) => option.text.length > 25));
      const longestIsRight = inWords.filter((question) => {
        const longest = Math.max(...question.options.map((option) => option.text.length));
        return question.options.find((option) => option.correct)!.text.length === longest;
      });
      expect(longestIsRight.length / Math.max(1, inWords.length)).toBeLessThan(0.15 + 1 / optionsPerQuestion);
    });

    it.each(Object.entries(mockExams))('weighs the mock exam %s as the syllabus does', (bank, weights) => {
      const questions = questionsOf(bank);
      const counts = Object.fromEntries(Object.keys(weights)
        .map((section) => [section, questions.filter((question) => question.topic.startsWith(section)).length]));
      expect(counts).toEqual(weights);
    });
  });
}
