import { renderFormulas, takeDefinitions, type Scope } from './calculations';
import { OPTION_LETTERS, correctLetters, hasSeveralAnswers, inMixedOrder, parseQuestionBank, withBalancedLetters, type ExamQuestion } from './QuestionBank';
import { withSnippetOutputs } from './snippets';

export interface ExamLabels {
  readonly question: string;
  readonly answer: string;
  readonly answers: string;
  readonly and: string;
}

export const LABELS = {
  fr: { question: 'Question', answer: 'réponse', answers: 'réponses', and: 'et' },
  en: { question: 'Question', answer: 'answer', answers: 'answers', and: 'and' },
} as const satisfies Record<string, ExamLabels>;

const DIRECTIVE = /^\{\{(questions|answers|drill|key|sections)((?:-(?:en|mixed))*):([a-z0-9-]+)\}\}$/gm;

function renderQuestion(question: ExamQuestion, number: string, labels: ExamLabels): string {
  const options = question.options.map((option, index) => `**${OPTION_LETTERS[index]}.** ${option.text}`);
  return `::: exam-question\n**${labels.question}${number}.** ${question.stem}\n\n${options.join('\\\n')}\n:::`;
}

function renderAnswer(question: ExamQuestion, number: string, labels: ExamLabels): string {
  const reference = question.reference === '' ? question.topic : `${question.topic}, ${question.reference}`;
  const several = hasSeveralAnswers(question);
  const lettered = question.options.map((option, index) => ({ option, letter: OPTION_LETTERS[index] }));
  const explained = (correct: boolean): string => lettered
    .filter(({ option }) => option.correct === correct)
    .map(({ option, letter }) => `**${letter}** : ${option.rationale}`)
    .join('\\\n');
  const right = several ? `\n\n${explained(true)}` : ` ${question.options.find((option) => option.correct)?.rationale}`;
  const letters = correctLetters(question).join(` ${labels.and} `);
  return `::: exam-answer\n**${labels.question}${number}, ${several ? labels.answers : labels.answer} ${letters}** *(${reference})*.${right}\n\n${explained(false)}\n:::`;
}

const KEY_COLUMNS = 10;

function renderKey(questions: readonly ExamQuestion[]): string {
  const cells = questions.map((question, index) => `${index + 1} **${correctLetters(question).join(', ')}**`);
  const rows: string[] = [];
  for (let start = 0; start < cells.length; start += KEY_COLUMNS) rows.push(`| ${cells.slice(start, start + KEY_COLUMNS).join(' | ')} |`);
  const header = `|${'   |'.repeat(KEY_COLUMNS)}\n|${':-:|'.repeat(KEY_COLUMNS)}`;
  return `${header}\n${rows.join('\n')}`;
}

function renderSections(questions: readonly ExamQuestion[]): string {
  const sections = [...new Set(questions.map((question) => question.topic[0]))].sort();
  const rows = sections.map((section) => {
    const numbers = questions.flatMap((question, index) => (question.topic.startsWith(section) ? [index + 1] : []));
    return `| **${section}** | ${numbers.join(', ')} | … / ${numbers.length} |`;
  });
  return `| Section | Questions | Votre score |\n|:-:|---|:-:|\n${rows.join('\n')}`;
}

export function renderExamDirectives(source: string, readBank: (name: string) => string, shared: Scope = {}): string {
  const { text, scope } = takeDefinitions(source, shared);
  return withSnippetOutputs(renderFormulas(text, scope, 'fr')).replace(DIRECTIVE, (_, kind: string, variants: string, name: string) => {
    const language = variants.includes('-en') ? 'en' : 'fr';
    const labels = LABELS[language];
    const written = parseQuestionBank(readBank(name), name, language, shared);
    const questions = withBalancedLetters(variants.includes('-mixed') ? inMixedOrder(written, name) : written, name);
    if (kind === 'key') return renderKey(questions);
    if (kind === 'sections') return renderSections(questions);
    const numbered = (render: typeof renderQuestion) => questions
      .map((question, index) => render(question, questions.length === 1 ? '' : ` ${index + 1}`, labels)).join('\n\n');
    if (kind === 'questions') return numbered(renderQuestion);
    if (kind === 'answers') return numbered(renderAnswer);
    return `${numbered(renderQuestion)}\n\n${numbered(renderAnswer)}`;
  });
}
