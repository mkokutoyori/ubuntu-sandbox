import { describe, expect, it } from 'vitest';
import { correctLetters, hasSeveralAnswers, parseQuestionBank, withBalancedLetters } from '../../../../scripts/tutorial-pdf/exam/QuestionBank';
import { renderExamDirectives } from '../../../../scripts/tutorial-pdf/exam/renderQuestions';

const ONE_ANSWER = '# A1\nOne?\n+ yes | because.\n- no | wrong.\n- maybe | vague.\n- never | false.';
const TWO_ANSWERS = '# A1\nWhich TWO?\n+ first | first reason.\n+ second | second reason.\n- third | third reason.\n- fourth | fourth reason.';

describe('the question bank of the exam books', () => {
  it('reads a question with several right answers', () => {
    const [question] = parseQuestionBank(TWO_ANSWERS, 'bank');
    expect(hasSeveralAnswers(question)).toBe(true);
    expect(correctLetters(question)).toEqual(['A', 'B']);
  });

  it('still refuses a question without a right answer, or without a wrong one', () => {
    expect(() => parseQuestionBank(TWO_ANSWERS.replace(/^\+/gm, '-'), 'bank')).toThrow(/right answer/);
    expect(() => parseQuestionBank(TWO_ANSWERS.replace(/^-/gm, '+'), 'bank')).toThrow(/right answer/);
  });

  it('keeps the letters of the other questions balanced', () => {
    const single = [1, 2, 3, 4].map((rank) => ONE_ANSWER.replace('One?', `One ${rank}?`));
    const questions = withBalancedLetters(parseQuestionBank([...single, TWO_ANSWERS].join('\n\n'), 'bank'), 'bank');
    expect(questions.slice(0, 4).flatMap(correctLetters).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(correctLetters(questions[4])).toHaveLength(2);
  });

  it('prints every right letter with its reason', () => {
    const rendered = renderExamDirectives('{{drill-en:bank}}\n\n{{key-en:bank}}', () => TWO_ANSWERS);
    expect(rendered).toMatch(/answers [A-D] and [A-D]\*\*/);
    expect(rendered).toMatch(/\*\*[A-D]\*\* : first reason\./);
    expect(rendered).toMatch(/\*\*[A-D]\*\* : second reason\./);
    expect(rendered).toMatch(/1 \*\*[A-D], [A-D]\*\*/);
  });
});
