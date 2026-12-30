import { renderFormulas, takeDefinitions, type NumberLanguage, type Scope } from './calculations';

export interface AnswerOption {
  readonly text: string;
  readonly rationale: string;
  readonly correct: boolean;
}

export interface ExamQuestion {
  readonly topic: string;
  readonly reference: string;
  readonly stem: string;
  readonly options: readonly AnswerOption[];
}

export const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
export type OptionLetter = (typeof OPTION_LETTERS)[number];

const HEADER = /^# ([A-Z]\d{1,2})(?: \((.+)\))?$/;
const FEWEST_OPTIONS = 3;
const OPTION = /^([+-]) (.+?) \| (.+)$/;

function parseQuestion(written: string, bank: string, language: NumberLanguage, shared: Scope): ExamQuestion {
  const { text: block, scope } = takeDefinitions(written, shared);
  const lines = block.split('\n').map((line) => line.trimEnd());
  const header = HEADER.exec(lines[0]);
  if (header === null) throw new Error(`${bank}: unreadable question header "${lines[0]}"`);
  const firstOption = lines.findIndex((line) => /^[+-] /.test(line));
  const stem = lines.slice(1, firstOption).join('\n').trim();
  const options = lines.slice(firstOption).filter((line) => line !== '').map((line) => {
    const option = OPTION.exec(line);
    if (option === null) throw new Error(`${bank}: unreadable option "${line}"`);
    return {
      correct: option[1] === '+',
      text: renderFormulas(option[2], scope, language),
      rationale: renderFormulas(option[3], scope, 'fr'),
    };
  });
  const right = options.filter((option) => option.correct).length;
  if (stem === '' || options.length < FEWEST_OPTIONS || options.length > OPTION_LETTERS.length || right === 0 || right === options.length) {
    throw new Error(`${bank}: "${stem.slice(0, 60)}" needs a stem, three or four options, a right answer and a wrong one`);
  }
  if (new Set(options.map((option) => option.text)).size !== options.length) {
    throw new Error(`${bank}: two options of "${stem.slice(0, 60)}" read the same`);
  }
  return { topic: header[1], reference: header[2] ?? '', stem: renderFormulas(stem, scope, language), options };
}

export function parseQuestionBank(text: string, bank: string, language: NumberLanguage = 'fr', shared: Scope = {}): ExamQuestion[] {
  return text.split(/\n(?=# )/).map((block) => block.trim()).filter((block) => block !== '')
    .map((block) => parseQuestion(block, bank, language, shared));
}

function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (const character of seed) state = Math.imul(state ^ character.charCodeAt(0), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) + 0x6d2b79f5 | 0;
    return ((state ^ (state >>> 13)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let last = result.length - 1; last > 0; last -= 1) {
    const other = Math.floor(random() * (last + 1));
    [result[last], result[other]] = [result[other], result[last]];
  }
  return result;
}

export function hasSeveralAnswers(question: ExamQuestion): boolean {
  return question.options.filter((option) => option.correct).length > 1;
}

export function withBalancedLetters(questions: readonly ExamQuestion[], seed: string): ExamQuestion[] {
  const random = seededRandom(seed);
  const letters = questions[0].options.length;
  const single = questions.filter((question) => !hasSeveralAnswers(question));
  const firstLetter = single.length < letters ? Math.floor(seededRandom(`${seed}:first`)() * letters) : 0;
  const positions = shuffled(single.map((_, index) => (firstLetter + index) % letters), random);
  return questions.map((question) => {
    if (hasSeveralAnswers(question)) return { ...question, options: shuffled(question.options, random) };
    const position = positions[single.indexOf(question)];
    const wrong = shuffled(question.options.filter((option) => !option.correct), random);
    const right = question.options.filter((option) => option.correct);
    return { ...question, options: [...wrong.slice(0, position), ...right, ...wrong.slice(position)] };
  });
}

export function correctLetters(question: ExamQuestion): readonly OptionLetter[] {
  return OPTION_LETTERS.filter((_, index) => question.options[index]?.correct);
}

export function inMixedOrder(questions: readonly ExamQuestion[], seed: string): ExamQuestion[] {
  return shuffled(questions, seededRandom(`${seed}:order`));
}
