export interface Place {
  readonly source: string | null;
  readonly line: number;
}

export type RegexText = { readonly text: string; readonly typed: boolean };

export type Lvalue =
  | { readonly kind: 'var'; readonly name: string; readonly place: Place }
  | { readonly kind: 'index'; readonly name: string; readonly subscripts: readonly (readonly Expression[])[]; readonly place: Place }
  | { readonly kind: 'field'; readonly index: Expression; readonly place: Place };

export type Expression =
  | Lvalue
  | { readonly kind: 'number'; readonly value: number; readonly text: string }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'regex'; readonly text: string; readonly typed: boolean; readonly place: Place }
  | { readonly kind: 'group'; readonly inner: Expression }
  | { readonly kind: 'assign'; readonly operator: string; readonly target: Lvalue; readonly value: Expression; readonly place: Place }
  | { readonly kind: 'step'; readonly target: Lvalue; readonly by: 1 | -1; readonly prefix: boolean; readonly place: Place }
  | { readonly kind: 'condition'; readonly test: Expression; readonly yes: Expression; readonly no: Expression }
  | { readonly kind: 'logical'; readonly operator: '&&' | '||'; readonly left: Expression; readonly right: Expression }
  | { readonly kind: 'not'; readonly operand: Expression }
  | { readonly kind: 'sign'; readonly operator: '-' | '+'; readonly operand: Expression }
  | { readonly kind: 'match'; readonly negated: boolean; readonly left: Expression; readonly right: Expression; readonly place: Place }
  | { readonly kind: 'in'; readonly subscripts: readonly Expression[]; readonly array: Lvalue; readonly place: Place }
  | { readonly kind: 'compare'; readonly operator: string; readonly left: Expression; readonly right: Expression }
  | { readonly kind: 'concat'; readonly parts: readonly Expression[] }
  | { readonly kind: 'arithmetic'; readonly operator: string; readonly left: Expression; readonly right: Expression; readonly place: Place }
  | { readonly kind: 'getline'; readonly into: Lvalue | null; readonly from: { readonly kind: 'file' | 'command' | 'coprocess'; readonly name: Expression } | null; readonly place: Place }
  | { readonly kind: 'builtin'; readonly name: string; readonly args: readonly Expression[]; readonly place: Place }
  | { readonly kind: 'call'; readonly name: string; readonly args: readonly Expression[]; readonly indirect: boolean; readonly place: Place };

export type OutputKind = 'file' | 'append' | 'pipe' | 'coprocess';

export interface OutputTarget {
  readonly kind: OutputKind;
  readonly name: Expression;
}

export type CaseLabel = { readonly kind: 'value'; readonly value: Expression } | { readonly kind: 'default' };

export type Statement =
  | { readonly kind: 'expression'; readonly value: Expression; readonly place: Place }
  | { readonly kind: 'print' | 'printf'; readonly args: readonly Expression[]; readonly target: OutputTarget | null; readonly place: Place }
  | { readonly kind: 'block'; readonly body: readonly Statement[] }
  | { readonly kind: 'if'; readonly test: Expression; readonly yes: Statement; readonly no: Statement | null }
  | { readonly kind: 'while'; readonly test: Expression; readonly body: Statement }
  | { readonly kind: 'do'; readonly body: Statement; readonly test: Expression }
  | { readonly kind: 'for'; readonly first: Statement | null; readonly test: Expression | null; readonly next: Statement | null; readonly body: Statement }
  | { readonly kind: 'for-in'; readonly variable: string; readonly array: Lvalue; readonly body: Statement; readonly place: Place }
  | { readonly kind: 'switch'; readonly value: Expression; readonly cases: readonly { readonly label: CaseLabel; readonly body: readonly Statement[] }[] }
  | { readonly kind: 'delete'; readonly name: string; readonly subscripts: readonly (readonly Expression[])[] | null; readonly place: Place }
  | { readonly kind: 'next' | 'nextfile' | 'break' | 'continue'; readonly place: Place }
  | { readonly kind: 'exit' | 'return'; readonly value: Expression | null; readonly place: Place };

export type RuleKind = 'BEGIN' | 'END' | 'BEGINFILE' | 'ENDFILE' | 'Rule';

export interface Rule {
  readonly kind: RuleKind;
  readonly pattern: Expression | null;
  readonly until: Expression | null;
  readonly body: Statement | null;
  readonly place: Place;
}

export interface UserFunction {
  readonly name: string;
  readonly parameters: readonly string[];
  readonly body: Statement;
  readonly place: Place;
}

export interface GawkProgram {
  readonly rules: readonly Rule[];
  readonly functions: ReadonlyMap<string, UserFunction>;
  readonly variables: ReadonlySet<string>;
}
