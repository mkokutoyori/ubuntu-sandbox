/**
 * The training calculator of the CFA Level I book: tutoriels/cfa-niveau-1-de-zero-a-heros/outils/calculatrice.html.
 * The engine and the exercises are read out of the page itself. Every key sequence of the book is played and compared
 * with the RENDERED chapter; the other cases are computed independently here, or are standard textbook results.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

interface Display {
  readonly text: string;
  readonly label: string;
  readonly value: number;
  readonly error: number;
  readonly indicators: readonly string[];
}
interface Engine {
  press(key: string): Display;
  display(): Display;
  snapshot(): unknown;
  restore(snapshot: unknown): void;
}
interface EngineClass {
  new (options?: { seed: number }): Engine;
  readonly SECOND_OF: Record<string, string | null>;
  keysOf(sequence: string): string[];
}
interface Exercise {
  readonly id: string;
  readonly chapter: number;
  readonly kind: 'book' | 'table' | 'answer';
  readonly keys: string;
  readonly expected?: number;
  readonly decimals?: number;
  readonly expectedText?: string;
}

const book = join(process.cwd(), 'tutoriels/cfa-niveau-1-de-zero-a-heros');
const page = readFileSync(join(book, 'outils/calculatrice.html'), 'utf8');
const script = (id: string) => new RegExp(`<script id="${id}">\\n([\\s\\S]*?)</script>`).exec(page)![1];
const { CalculatorEngine, EXERCISES, prepare, matchesBook } = runInThisContext(
  `(() => { ${script('engine')}\n${script('exercises')}\nreturn { CalculatorEngine, EXERCISES, prepare, matchesBook }; })()`,
) as {
  CalculatorEngine: EngineClass;
  EXERCISES: readonly Exercise[];
  prepare(engine: Engine, exercise: Exercise): void;
  matchesBook(exercise: Exercise, display: Display): boolean;
};

function play(sequence: string, engine: Engine = new CalculatorEngine()): Display {
  CalculatorEngine.keysOf(sequence).forEach((key) => engine.press(key));
  return engine.display();
}
const shown = (sequence: string) => play(sequence).text;
const FULL = '2nd FORMAT 9 ENTER 2nd QUIT';
const value = (sequence: string) => play(`${FULL} ${sequence}`).value;

function chapterText(chapter: number): string {
  const file = readdirSync(join(book, 'rendu')).find((name) => name.startsWith(String(chapter).padStart(3, '0')))!;
  return readFileSync(join(book, 'rendu', file), 'utf8').replace(/[\u00a0\u202f]/g, ' ');
}

describe('the exercises of the book', () => {
  it.each(EXERCISES.map((exercise) => [exercise.id, exercise] as const))('%s gives the result of the book', (_, exercise) => {
    const engine = new CalculatorEngine();
    prepare(engine, exercise);
    const display = play(exercise.keys, engine);
    expect(matchesBook(exercise, display), `${display.label} ${display.text}`).toBe(true);
  });

  it.each(EXERCISES.filter(({ kind, decimals }) => kind !== 'answer' && decimals! >= 1).map((exercise) => [exercise.id, exercise] as const))(
    '%s expects a number the chapter prints', (_, { chapter, expected, decimals }) => {
      const candidates = [[expected!, decimals!], [expected! * 100, Math.max(decimals! - 2, 0)], [expected!, 0], [expected!, 3]] as const;
      const written = candidates.flatMap(([number, places]) => {
        const text = Math.abs(number).toFixed(places);
        const grouped = text.replace(/\B(?=(\d{3})+(?!\d))(?=.*\.)/g, ' ');
        return [text, grouped].flatMap((form) => [form, form.replace('.', ',')]);
      });
      expect(written.some((text) => chapterText(chapter).includes(text)), written.join(' | ')).toBe(true);
    });

  it('covers every chapter that shows calculator keys', () => {
    const chapters = readdirSync(join(book, 'rendu'))
      .filter((name) => /`(CPT|2nd|IRR|CF)`/.test(readFileSync(join(book, 'rendu', name), 'utf8')));
    const covered = new Set(EXERCISES.map(({ chapter }) => chapter));
    expect(chapters.length).toBeGreaterThan(8);
    expect(chapters.map((name) => Number(name.slice(0, 3))).filter((chapter) => !covered.has(chapter))).toEqual([]);
  });
});

describe('arithmetic', () => {
  it.each([
    ['1 + 2 × 3 =', '9.00'],
    ['2nd FORMAT ↓ ↓ ↓ ↓ 2nd SET 2nd QUIT 1 + 2 × 3 =', '7.00'],
    ['2nd FORMAT ↓ ↓ ↓ ↓ 2nd SET 2nd QUIT 2 × 3 y^x 2 + 1 =', '19.00'],
    ['7 × ( 3 + 5 ) =', '56.00'],
    ['5 × + 3 =', '8.00'],
    ['12345,678 =', '12,345.68'],
    ['1 ÷ 3 = 2nd ROUND × 3 =', '0.99'],
    ['1,005 =', '1.01'],
    ['453 × 7 % =', '31.71'],
    ['498 + 7 % =', '532.86'],
    ['3 × 2nd K 8 = 7 =', '56.00'],
    ['5 2nd x! =', '120.00'],
    ['52 2nd nCr 5 =', '2,598,960.00'],
    ['8 2nd nPr 3 =', '336.00'],
    ['30 2nd SIN', '0.50'],
    ['180 2nd SIN', '0.00'],
    ['0,5 INV 2nd SIN', '30.00'],
    ['1 2nd HYP 2nd TAN', '0.76'],
    ['3 STO 1 4 STO + 1 RCL 1', '7.00'],
    ['2 STO 3 5 STO y^x 3 RCL 3', '32.00'],
    ['3 + 4 = 2nd QUIT 2nd ANS', '7.00'],
    ['123 →', '12'],
    ['123456789 × 1000 =', '1.234568E11'],
  ])('%s shows %s', (sequence, expected) => {
    expect(shown(sequence)).toBe(expected);
  });

  it('works on thirteen digits, not on what the screen shows', () => {
    expect(value('1 ÷ 3 = × 3 =')).toBeCloseTo(1, 12);
    expect(value('1,1 − 1 =')).toBe(0.1);
  });

  it.each([
    ['1 ÷ 0 =', 1], ['70 2nd x!', 1], ['4 +/− √x', 2], ['0 LN', 2], ['2,5 2nd x!', 2],
    ['2nd FORMAT ↓ ↓ ↓ ↓ 2nd SET 2nd QUIT ( ( ( ( ( ( ( ( ( ( ( ( ( ( ( (', 3],
    ['2nd P/Y 0 ENTER', 4], ['2nd FORMAT 12 ENTER', 4], ['2nd AMORT 5 ENTER ↓ 2 ENTER ↓', 4],
    ['10 N 100 PV 200 FV CPT I/Y', 5], ['CF 100 ENTER IRR CPT', 5], ['2nd DATE 13,0126 ENTER', 6],
  ])('%s answers Error %i', (sequence, code) => {
    const engine = new CalculatorEngine();
    expect(play(sequence, engine).text).toBe(`Error ${code}`);
    expect(play('5', engine).error).toBe(code);
    expect(play('CE/C', engine).error).toBe(0);
  });
});

describe('time value of money', () => {
  it('keeps the five values together whichever one is asked', () => {
    const engine = new CalculatorEngine();
    play(`${FULL} 2nd P/Y 12 ENTER 2nd BGN 2nd SET 2nd QUIT 36 N 7,5 I/Y 20000 PV 1500 +/− FV CPT PMT`, engine);
    const payment = engine.display().value;
    expect(play('CPT N', engine).value).toBeCloseTo(36, 8);
    expect(play('CPT I/Y', engine).value).toBeCloseTo(7.5, 8);
    expect(play('CPT PV', engine).value).toBeCloseTo(20000, 6);
    expect(play('CPT FV', engine).value).toBeCloseTo(-1500, 6);
    expect(play('CPT PMT', engine).value).toBeCloseTo(payment, 8);
  });

  it('multiplies an annuity by one plus the rate when payments come first', () => {
    const end = value('10 N 5 I/Y 100 PMT CPT PV');
    const begin = play(`${FULL} 2nd BGN 2nd SET 2nd QUIT 10 N 5 I/Y 100 PMT CPT PV`);
    expect(begin.value).toBeCloseTo(end * 1.05, 8);
    expect(begin.indicators).toContain('BGN');
  });

  it('copies P/Y into C/Y and lets C/Y differ', () => {
    expect(shown('2nd P/Y 12 ENTER ↓')).toBe('12.00');
    expect(value('2nd P/Y 1 ENTER ↓ 2 ENTER 2nd QUIT 1 N 6 I/Y 100 +/− PV CPT FV')).toBeCloseTo(106.09, 8);
  });

  it('accepts a zero rate and a negative one', () => {
    expect(value('10 N 0 I/Y 100 PMT CPT PV')).toBe(-1000);
    expect(value('2 N 100 +/− PV 81 FV CPT I/Y')).toBeCloseTo(-10, 8);
  });

  it('clears the five values without touching the payments per year', () => {
    expect(shown('2nd P/Y 12 ENTER 2nd QUIT 5 N 2nd CLR_TVM RCL N')).toBe('0.00');
    expect(shown('2nd P/Y 12 ENTER 2nd QUIT 2nd CLR_TVM 2 2nd xP/Y')).toBe('24.00');
  });

  it('splits payments between principal and interest', () => {
    const engine = new CalculatorEngine();
    play(`${FULL} 1000 PV 5 I/Y 5 N CPT PMT 2nd AMORT 1 ENTER ↓ 5 ENTER ↓`, engine);
    expect(engine.display().value).toBeCloseTo(0, 8);
    expect(play('↓', engine).value).toBeCloseTo(-1000, 8);
    expect(play('↓', engine).value).toBeCloseTo(-154.874, 3);
  });
});

describe('cash flows', () => {
  const flows = 'CF 7000 +/− ENTER ↓ 3000 ENTER ↓ ↓ 5000 ENTER ↓ 4 ENTER ↓ 4000 ENTER';
  const npv = (list: number[], rate: number) => list.reduce((total, flow, year) => total + flow / (1 + rate) ** year, 0);
  const list = [-7000, 3000, 5000, 5000, 5000, 5000, 4000];

  it('repeats a flow as many times as Fnn says', () => {
    expect(value(`${flows} NPV 20 ENTER ↓ CPT`)).toBeCloseTo(npv(list, 0.2), 6);
    expect(npv(list, value(`${flows} IRR CPT`) / 100)).toBeCloseTo(0, 6);
  });

  it('inserts and deletes a flow', () => {
    const moved = [-7000, 3000, 4000, 5000, 5000, 5000, 5000];
    expect(value(`${flows} 2nd DEL ↑ ↑ 2nd INS 4000 ENTER NPV 20 ENTER ↓ CPT`)).toBeCloseTo(npv(moved, 0.2), 6);
  });

  it('refuses an uneven count and forgets everything on CLR WORK', () => {
    expect(shown('CF ↓ 5 ENTER ↓ 1,5 ENTER')).toBe('Error 4');
    expect(shown(`${flows} 2nd CLR_WORK ↓`)).toBe('0.00');
  });
});

describe('the other worksheets', () => {
  it('prices a bond and finds its yield back', () => {
    const engine = new CalculatorEngine();
    play('2nd BOND 6,1206 ENTER ↓ 7 ENTER ↓ 12,3107 ENTER ↓ ↓ 2nd SET ↓ ↓ 8 ENTER ↓ CPT', engine);
    expect(engine.display().text).toBe('98.56');
    expect(play('↓', engine).text).toBe('3.15');
    expect(play('↑ ↑ 0 ENTER CPT', engine).text).toBe('8.00');
  });

  it.each([
    ['2nd ICONV 15 ENTER ↓ ↓ 4 ENTER ↑ CPT', '15.87'],
    ['2nd DATE 9,0403 ENTER ↓ 11,0103 ENTER ↓ CPT', '58.00'],
    ['2nd DATE 9,0403 ENTER ↓ ↓ 58 ENTER ↑ CPT', 'SAT 11-01-2003'],
    ['2nd DATE 1,3126 ENTER ↓ 3,3126 ENTER ↓ ↓ 2nd SET ↑ CPT', '60.00'],
    ['2nd PROFIT 100 ENTER ↓ 125 ENTER ↓ CPT', '20.00'],
    ['2nd BRKEVN 3000 ENTER ↓ 15 ENTER ↓ 20 ENTER ↓ ↓ CPT', '600.00'],
    ['2nd Δ% 658 ENTER ↓ 700 ENTER ↓ CPT', '6.38'],
    ['2nd DEPR ↓ 5 ENTER ↓ ↓ 1000 ENTER ↓ 100 ENTER ↓ 2 ENTER ↓', '180.00'],
    ['2nd DEPR 2nd SET ↓ 5 ENTER ↓ ↓ 1000 ENTER ↓ 100 ENTER ↓ 2 ENTER ↓', '240.00'],
    ['2nd DEPR 2nd SET 2nd SET ↓ 5 ENTER ↓ ↓ 1000 ENTER ↓ 100 ENTER ↓ 2 ENTER ↓', '240.00'],
    ['5 STO 4 2nd MEM ↓ ↓ ↓ ↓', '5.00'],
    ['2nd FORMAT ↓ ↓ ↓ 2nd SET 2nd QUIT 1234,5 =', '1.234,50'],
  ])('%s shows %s', (sequence, expected) => {
    expect(shown(sequence)).toBe(expected);
  });

  it.each([['SL', 0], ['SYD', 1], ['DBX', 3]])('depreciates the whole base with %s, a partial first year included', (_, changes) => {
    const method = '2nd SET '.repeat(changes);
    const end = play(`2nd DEPR ${method} ↓ 5 ENTER ↓ 4 ENTER ↓ 1000 ENTER ↓ 100 ENTER ↓ 6 ENTER ↓ ↓ ↓`);
    expect(end.label).toBe('RDV');
    expect(end.value).toBeCloseTo(0, 8);
  });

  it('fits a line and predicts both ways', () => {
    const data = '2nd DATA 1 ENTER ↓ 3 ENTER ↓ 2 ENTER ↓ 5 ENTER ↓ 3 ENTER ↓ 7 ENTER 2nd STAT';
    const down = (count: number) => ' ↓'.repeat(count);
    expect(play(`${data}${down(8)}`)).toMatchObject({ label: 'a', value: 1 });
    expect(play(`${data}${down(9)}`)).toMatchObject({ label: 'b', value: 2 });
    expect(play(`${data}${down(10)}`)).toMatchObject({ label: 'r', value: 1 });
    expect(play(`${data}${down(11)} 10 ENTER ↓ CPT`)).toMatchObject({ label: "Y'", value: 21 });
    expect(play(`${data}${down(12)} 21 ENTER ↑ CPT`)).toMatchObject({ label: "X'", value: 10 });
  });

  it('fits a power curve', () => {
    const data = '2nd DATA 1 ENTER ↓ 3 ENTER ↓ 2 ENTER ↓ 12 ENTER ↓ 3 ENTER ↓ 27 ENTER 2nd STAT 2nd SET 2nd SET 2nd SET';
    expect(play(`${data} ↓ ↓ ↓ ↓ ↓ ↓ ↓ ↓`).value).toBeCloseTo(3, 9);
    expect(play(`${data} ↓ ↓ ↓ ↓ ↓ ↓ ↓ ↓ ↓`).value).toBeCloseTo(2, 9);
  });

  it('goes back to factory settings on RESET, only after ENTER', () => {
    const engine = new CalculatorEngine();
    play('2nd FORMAT 4 ENTER 2nd QUIT 7 STO 1 2nd RESET 2nd QUIT', engine);
    expect(play('RCL 1', engine).text).toBe('7.0000');
    expect(play('2nd RESET ENTER RCL 1', engine).text).toBe('0.00');
  });

  it('keeps its memories when switched off, and can be saved and restored', () => {
    const engine = new CalculatorEngine();
    play('7 STO 1 ON/OFF', engine);
    expect(play('8', engine).text).toBe('');
    expect(play('ON/OFF RCL 1', engine).text).toBe('7.00');
    const other = new CalculatorEngine();
    other.restore(engine.snapshot());
    expect(other.display()).toEqual(engine.display());
  });

  it('never throws, whatever is pressed', () => {
    const engine = new CalculatorEngine();
    const keys = Object.keys(CalculatorEngine.SECOND_OF).filter((key) => key !== 'ON/OFF');
    let seed = 7;
    for (let step = 0; step < 60000; step++) {
      seed = (seed * 16807) % 2147483647;
      const display = engine.press(keys[seed % keys.length]);
      if (display.error) engine.press('CE/C');
      if (!Number.isFinite(display.value) || /NaN|undefined|Infinity/.test(display.text)) throw new Error(display.text);
    }
    expect(engine.display().error).toBe(0);
  });
});

interface Plan { readonly amount: number; readonly rate: number; readonly years: number; readonly perYear: number }
interface YearRow { readonly year: number; readonly simple: number; readonly compound: number; readonly continuous: number }

describe('the interest curves of chapter 3', () => {
  const { InterestCurves: curves } = runInThisContext(`(() => { ${script('interest')}\nreturn { InterestCurves }; })()`) as {
    InterestCurves: {
      readonly PER_YEAR: readonly number[];
      readonly EXAMPLES: readonly (Plan & { readonly title: string })[];
      rowsOf(plan: Plan): readonly YearRow[];
      doubling(plan: Plan): { readonly rule: number; readonly exact: number };
      keysFor(plan: Plan): string;
      ticks(highest: number, wanted: number, lowest?: number): readonly number[];
    };
  };
  const last = (plan: Plan) => curves.rowsOf(plan).at(-1)!;
  const chapter = chapterText(3);

  it('gives the sums the chapter prints', () => {
    const forty = last({ amount: 100, rate: 5, years: 40, perYear: 1 });
    expect(forty.simple).toBeCloseTo(300, 9);
    expect(chapter).toContain(`${forty.compound.toFixed(0)} euros`);
    const twelve = (perYear: number) => last({ amount: 100, rate: 12, years: 1, perYear });
    for (const perYear of curves.PER_YEAR) expect(chapter).toContain(`${perYear} fois par an : ${twelve(perYear).compound.toFixed(4)}`);
    expect(chapter).toContain(`en continu   : ${twelve(1).continuous.toFixed(4)}`);
  });

  it('doubles at 6 % when the chapter says so, and agrees with its rule of 72', () => {
    const { rule, exact } = curves.doubling({ amount: 100, rate: 6, years: 12, perYear: 1 });
    expect(rule).toBe(12);
    expect(chapter).toContain(`${exact.toFixed(1).replace('.', ',')} ans`);
  });

  it('starts every curve from the sum, and keeps simple below compound below continuous', () => {
    for (const perYear of curves.PER_YEAR) {
      const [first, second, ...others] = curves.rowsOf({ amount: 250, rate: 7.5, years: 50, perYear });
      expect([first.simple, first.compound, first.continuous]).toEqual([250, 250, 250]);
      expect(second.compound).toBeGreaterThanOrEqual(second.simple - 1e-9);
      for (const row of others) {
        expect(row.compound).toBeGreaterThan(row.simple);
        expect(row.continuous).toBeGreaterThan(row.compound);
      }
    }
  });

  it('shows keys that give the compound sum on the calculator', () => {
    const plans = [...curves.EXAMPLES, ...curves.PER_YEAR.map((perYear) => ({ amount: 1234.5, rate: 0.5, years: 50, perYear }))];
    for (const plan of plans) expect(value(curves.keysFor(plan))).toBeCloseTo(last(plan).compound, 4);
  });

  it('spaces the ticks of an axis on round numbers, from zero to no more than the highest value', () => {
    expect(curves.ticks(738.9, 5)).toEqual([0, 200, 400, 600]);
    expect(curves.ticks(40, 8)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40]);
    expect(curves.ticks(1, 8).at(-1)).toBeCloseTo(1, 9);
    expect(curves.ticks(60, 5, -100)).toEqual([-100, -50, 0, 50]);
  });
});

interface FlowPlan { readonly amounts: readonly number[]; readonly rate: number }

describe('the dated flows of chapters 5 and 43', () => {
  const { FlowPlans: flows } = runInThisContext(`(() => { ${script('engine')}\n${script('flows')}\nreturn { FlowPlans }; })()`) as {
    FlowPlans: {
      readonly EXAMPLES: readonly (FlowPlan & { readonly title: string })[];
      netValue(amounts: readonly number[], rate: number): number;
      rowsOf(plan: FlowPlan): readonly { readonly today: number }[];
      returnsOf(amounts: readonly number[]): readonly number[];
      keysFor(plan: FlowPlan): string;
    };
  };
  const [project, factory, mine] = flows.EXAMPLES;
  const printed = (number: number, decimals = 2) => number.toFixed(decimals).replace('.', ',').replace('-', '−');
  const rounded = (amounts: readonly number[]) => flows.returnsOf(amounts).map((rate) => Number(rate.toFixed(2)));

  it('gives the project of chapter 5: its value and its rate of return', () => {
    expect(chapterText(5)).toContain(`**${printed(flows.netValue(project.amounts, project.rate))}**`);
    expect(chapterText(5)).toContain(`**${printed(flows.returnsOf(project.amounts)[0])} %**`);
  });

  it('gives the table of the factory line by line, its total and its rate of return', () => {
    const chapter = chapterText(43);
    flows.rowsOf(factory).forEach(({ today }, year) => {
      expect(chapter).toContain(`| ${year} | ${printed(factory.amounts[year], 1)} | ${printed(today)} |`);
    });
    expect(chapter).toContain(`**${printed(flows.netValue(factory.amounts, factory.rate))}** |`);
    expect(chapter).toContain(`**${printed(flows.returnsOf(factory.amounts)[0])} %**`);
  });

  it('finds the two rates of the mine, and the values the chapter prints around them', () => {
    expect(rounded(mine.amounts)).toEqual([10, 40]);
    for (const rate of [0, 20, 30, 50]) {
      const net = flows.netValue(mine.amounts, rate);
      expect(chapterText(43)).toContain(`${rate}% : NPV = ${net > 0 ? '+' : ''}${net.toFixed(3)}`);
    }
  });

  it('finds a rate below zero, at zero or very high, and none when no rate cancels the total', () => {
    expect(rounded([-100, 50, 40])[0]).toBeLessThan(0);
    expect(flows.returnsOf([-100, 100])[0]).toBeCloseTo(0, 6);
    expect(rounded([-1, 6])).toEqual([500]);
    expect(rounded([100, 50])).toEqual([]);
    expect(rounded([10, -10, 10])).toEqual([]);
    expect(rounded([0, 0, 0])).toEqual([]);
  });

  it('adds up the discounted rows to the net value', () => {
    for (const plan of [project, factory, mine, { rate: 0, amounts: [-5, 0, 7] }]) {
      const total = flows.rowsOf(plan).reduce((sum, { today }) => sum + today, 0);
      expect(total).toBeCloseTo(flows.netValue(plan.amounts, plan.rate), 9);
    }
  });

  it('shows keys that give the same value, then the same rate, on the calculator', () => {
    const plans = [project, factory, mine, { rate: 7.5, amounts: [-1234.56, 0, 300, -20, 0, 0, 900, 1, 2, 3, 400] }, { rate: 0, amounts: [0, 12] }];
    for (const plan of plans) expect(value(flows.keysFor(plan))).toBeCloseTo(flows.netValue(plan.amounts, plan.rate), 6);
    for (const plan of [project, factory]) expect(value(`${flows.keysFor(plan)} IRR CPT`)).toBeCloseTo(flows.returnsOf(plan.amounts)[0], 6);
  });
});

interface Bond { readonly coupon: number; readonly years: number; readonly from: number; readonly to: number }
interface Move { readonly price: number; readonly percent: number }

describe('the bond of chapters 61, 64 and 65', () => {
  const { BondPlans: bonds } = runInThisContext(
    `(() => { ${script('engine')}\n${script('flows')}\n${script('bond')}\nreturn { BondPlans }; })()`,
  ) as {
    BondPlans: {
      readonly EXAMPLES: readonly (Bond & { readonly title: string })[];
      priceAt(bond: Bond, rate: number): number;
      sharesOf(bond: Bond): readonly { readonly year: number; readonly today: number; readonly weight: number }[];
      measuresOf(bond: Bond): { readonly macaulay: number; readonly modified: number; readonly convexity: number };
      movesOf(bond: Bond): { readonly before: number; readonly exact: Move; readonly duration: Move; readonly curved: Move };
      sideOfPar(bond: Bond, rate: number): string;
      keysFor(bond: Bond): string;
    };
  };
  const five: Bond = { coupon: 6, years: 5, from: 6, to: 7 };
  const comma = (number: number, decimals: number) => number.toFixed(decimals).replace('.', ',').replace('-', '−');
  const plus = (number: number) => `${number > 0 ? '+' : ''}${comma(number, 2)} %`;

  it('gives the prices of chapter 61 and the side of par', () => {
    const chapter = chapterText(61);
    for (const [rate, side, words] of [[5, 'premium', 'au-dessus du pair'], [6, 'par', 'au pair'], [7, 'discount', 'sous le pair']] as const) {
      expect(chapter).toContain(`| ${rate} % | ${comma(bonds.priceAt(five, rate), 3)} | **${words}**`);
      expect(bonds.sideOfPar(five, rate)).toBe(side);
    }
  });

  it('gives the three sensitivities of chapter 61', () => {
    for (const [years, coupon] of [[5, 6], [5, 2], [20, 6]]) {
      const [down, up] = [5, 7].map((to) => bonds.movesOf({ coupon, years, from: 6, to }).exact.percent);
      expect(chapterText(61)).toContain(`| ${years} ans, coupon de ${coupon} % | ${plus(down)} | ${plus(up)} |`);
    }
  });

  it('gives the weights and the duration of chapter 64', () => {
    const chapter = chapterText(64);
    for (const { year, today, weight } of bonds.sharesOf(five)) {
      expect(chapter).toContain(`| ${comma(today, 3)} | ${comma(weight, 4)} | ${comma(year * weight, 4)} |`);
    }
    expect(chapter).toContain(`**${comma(bonds.measuresOf(five).macaulay, 3)}**`);
    expect(bonds.measuresOf({ ...five, coupon: 0 }).macaulay).toBeCloseTo(5, 9);
  });

  it('gives the modified duration, the convexity and the estimates of chapter 65', () => {
    const chapter = chapterText(65);
    const { modified, convexity } = bonds.measuresOf(five);
    expect(chapter).toContain(`**${comma(modified, 3)}**`);
    expect(chapter).toContain(`est de ${comma(convexity, 2)}`);
    const { exact, duration, curved } = bonds.movesOf({ ...five, to: 8 });
    expect(chapter).toContain(`= ${comma(duration.percent, 3)} %`);
    expect(chapter).toContain(`**${comma(curved.percent, 3)} %**`);
    expect(chapter).toContain(`donnait ${comma(exact.percent, 3)} %`);
  });

  it('keeps the straight line under the curve, whatever the bond and the move', () => {
    for (const coupon of [0, 4.5, 15]) {
      for (const years of [1, 12, 30]) {
        for (const from of [0, 6, 15]) {
          for (const to of [0, 5.5, 15]) {
            const { exact, duration } = bonds.movesOf({ coupon, years, from, to });
            expect(exact.price).toBeGreaterThanOrEqual(duration.price - 1e-9);
          }
        }
      }
    }
  });

  it('shows keys that give the new price on the calculator', () => {
    const plans = [...bonds.EXAMPLES, { coupon: 0, years: 30, from: 1, to: 0.5 }, { coupon: 4.5, years: 1, from: 3, to: 0 }];
    for (const plan of plans) expect(-value(bonds.keysFor(plan))).toBeCloseTo(bonds.priceAt(plan, plan.to), 6);
  });
});

interface Trade { readonly position: string; readonly bought: number; readonly strike: number; readonly premium: number }
interface Quote { readonly spot: number; readonly strike: number; readonly months: number; readonly rate: number; readonly volatility: number }

describe('the options of chapters 72, 76 and 77', () => {
  const { OptionPlans: options } = runInThisContext(`(() => { ${script('options')}\nreturn { OptionPlans }; })()`) as {
    OptionPlans: {
      outcomeAt(trade: Trade, price: number): { readonly value: number; readonly share: number; readonly profit: number };
      boundsOf(trade: Trade): { readonly breakEven: number | undefined; readonly gain: number; readonly loss: number };
      quote(plan: Quote): { readonly placed: number; readonly call: number; readonly put: number };
      splitOf(plan: Quote, kind: 'call' | 'put'): { readonly price: number; readonly exercise: number; readonly time: number };
    };
  };
  const trade = (position: string, premium: number, strike = 25, bought = 24): Trade => ({ position, premium, strike, bought });
  const book77: Quote = { spot: 24, strike: 25, months: 12, rate: 3, volatility: 25 };
  const signed = (number: number) => `${number > 0 ? '+' : '−'}${Math.abs(number).toFixed(2).replace('.', ',')}`;

  it.each([
    ['long-call', 1.5, 'Acheteur du *call* (prime de 1,50)'], ['short-call', 1.5, 'Vendeur du *call*'],
    ['long-put', 2, 'Acheteur du *put* (prime de 2)'], ['short-put', 2, 'Vendeur du *put*'],
  ])('%s gives the line of the table of chapter 72', (position, premium, name) => {
    const profits = [20, 25, 30].map((price) => signed(options.outcomeAt(trade(position, premium), price).profit));
    expect(chapterText(72)).toContain(`| ${name} | ${profits.join(' | ')} |`);
  });

  it('gives the break-even points and the limits of chapter 72', () => {
    expect(options.boundsOf(trade('long-call', 1.5))).toEqual({ breakEven: 26.5, gain: Infinity, loss: -1.5 });
    expect(options.boundsOf(trade('long-put', 2))).toEqual({ breakEven: 23, gain: 23, loss: -2 });
    expect(options.boundsOf(trade('short-call', 1.5))).toEqual({ breakEven: 26.5, gain: 1.5, loss: -Infinity });
    expect(options.boundsOf(trade('short-put', 2))).toEqual({ breakEven: 23, gain: 2, loss: -23 });
    expect(options.outcomeAt(trade('short-call', 1.5), 100).profit).toBe(-73.5);
  });

  it('bounds the positions that hold the share, with or without a break-even point', () => {
    expect(options.boundsOf(trade('protective-put', 2.5))).toEqual({ breakEven: 26.5, gain: Infinity, loss: -1.5 });
    expect(options.boundsOf(trade('covered-call', 1.5))).toEqual({ breakEven: 22.5, gain: 2.5, loss: -22.5 });
    expect(options.boundsOf(trade('protective-put', 2, 40)).breakEven).toBeUndefined();
    expect(options.boundsOf(trade('covered-call', 2, 10)).breakEven).toBeUndefined();
  });

  it('never leaves its bounds and is worth nothing at the break-even point', () => {
    for (const position of ['long-call', 'short-call', 'long-put', 'short-put', 'protective-put', 'covered-call']) {
      for (const [premium, strike] of [[0.1, 5], [2, 24], [15, 45], [3, 40]]) {
        const plan = trade(position, premium, strike);
        const { breakEven, gain, loss } = options.boundsOf(plan);
        const profits = Array.from({ length: 401 }, (_, index) => options.outcomeAt(plan, index / 4).profit);
        expect(Math.max(...profits)).toBeLessThanOrEqual(gain + 1e-9);
        expect(Math.min(...profits)).toBeGreaterThanOrEqual(loss - 1e-9);
        if (breakEven !== undefined) expect(options.outcomeAt(plan, breakEven).profit).toBeCloseTo(0, 9);
        else expect(profits.every((profit) => profit > 0) || profits.every((profit) => profit < 0)).toBe(true);
      }
    }
  });

  it('is the limit of the tree of chapter 77, and keeps its put-call parity', () => {
    const [, call] = /500 pas : call ([\d.]+)/.exec(chapterText(77))!;
    const [, put] = /put ([\d.]+) \| parité/.exec(chapterText(77))!;
    expect(Math.abs(options.quote(book77).call - Number(call))).toBeLessThan(0.002);
    expect(Math.abs(options.quote(book77).put - Number(put))).toBeLessThan(0.002);
  });

  it('moves the way the table of chapter 76 says', () => {
    const raised: readonly (readonly [Partial<Quote>, number, number])[] = [
      [{ spot: 26 }, 1, -1], [{ strike: 27 }, -1, 1], [{ months: 18 }, 1, 1], [{ rate: 6 }, 1, -1], [{ volatility: 40 }, 1, 1],
    ];
    const before = options.quote(book77);
    for (const [change, call, put] of raised) {
      const after = options.quote({ ...book77, ...change });
      expect([Math.sign(after.call - before.call), Math.sign(after.put - before.put)]).toEqual([call, put]);
    }
    const deep = { ...book77, spot: 1 };
    expect(options.quote({ ...deep, months: 24 }).put).toBeLessThan(options.quote(deep).put);
    expect(options.splitOf(deep, 'put').time).toBeLessThan(0);
  });

  it('stays between the limits of chapter 76, and is worth its exercise value on the last day', () => {
    expect(chapterText(76)).toContain(`= **${options.quote({ ...book77, strike: 22, volatility: 0 }).call.toFixed(2).replace('.', ',')}**`);
    for (const spot of [0, 1, 24, 50]) {
      for (const months of [0, 1, 36]) {
        for (const volatility of [0, 25, 80]) {
          for (const strike of [5, 25, 45]) {
            const plan = { spot, strike, months, rate: 3, volatility };
            const { placed, call, put } = options.quote(plan);
            expect(call).toBeGreaterThanOrEqual(Math.max(0, spot - placed));
            expect(call).toBeLessThanOrEqual(spot);
            expect(put).toBeGreaterThanOrEqual(Math.max(0, placed - spot) - 1e-9);
            expect(put).toBeLessThanOrEqual(placed + 1e-6);
            expect(spot + put).toBeCloseTo(call + placed, 5);
            if (months === 0) expect(options.splitOf(plan, 'call').time).toBeCloseTo(0, 9);
          }
        }
      }
    }
  });
});

describe('the page', () => {
  it('stands alone, without a network resource, a comment or an evaluation of text', () => {
    expect(page).not.toMatch(/https?:|<link|\ssrc=|@import|url\(/);
    expect(page).not.toMatch(/\beval\(|new Function|<!--|\/\*|^\s*\/\//m);
  });
});
