import { OPTION_LETTERS, correctLetter, parseQuestionBank, withBalancedLetters, type ExamQuestion } from './QuestionBank';

export interface ExamLabels {
  readonly question: string;
  readonly answer: string;
}

export const LABELS = {
  fr: { question: 'Question', answer: 'réponse' },
  en: { question: 'Question', answer: 'answer' },
} as const satisfies Record<string, ExamLabels>;

const DIRECTIVE = /^\{\{(questions|answers|drill)(?:-(en))?:([a-z0-9-]+)\}\}$/gm;

function renderQuestion(question: ExamQuestion, number: string, labels: ExamLabels): string {
  const options = question.options.map((option, index) => `**${OPTION_LETTERS[index]}.** ${option.text}`);
  return `::: exam-question\n**${labels.question}${number}.** ${question.stem}\n\n${options.join('\\\n')}\n:::`;
}

function renderAnswer(question: ExamQuestion, number: string, labels: ExamLabels): string {
  const reference = question.reference === '' ? question.topic : `${question.topic}, ${question.reference}`;
  const right = question.options.find((option) => option.correct)!;
  const wrong = question.options
    .map((option, index) => ({ option, letter: OPTION_LETTERS[index] }))
    .filter(({ option }) => !option.correct)
    .map(({ option, letter }) => `**${letter}** : ${option.rationale}`);
  return `::: exam-answer\n**${labels.question}${number}, ${labels.answer} ${correctLetter(question)}** *(${reference})*. ${right.rationale}\n\n${wrong.join('\\\n')}\n:::`;
}

export function renderExamDirectives(source: string, readBank: (name: string) => string): string {
  return source.replace(DIRECTIVE, (_, kind: string, language: string | undefined, name: string) => {
    const labels = LABELS[language === 'en' ? 'en' : 'fr'];
    const questions = withBalancedLetters(parseQuestionBank(readBank(name), name), name);
    const numbered = (render: typeof renderQuestion) => questions
      .map((question, index) => render(question, questions.length === 1 ? '' : ` ${index + 1}`, labels)).join('\n\n');
    if (kind === 'questions') return numbered(renderQuestion);
    if (kind === 'answers') return numbered(renderAnswer);
    return `${numbered(renderQuestion)}\n\n${numbered(renderAnswer)}`;
  });
}
