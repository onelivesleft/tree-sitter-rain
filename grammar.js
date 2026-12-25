/**
 * @file A tree-sitter grammar for 'rain.
 *
 * Statements end at a line's end (the external scanner's _newline, which
 * it gives only where a statement can end: inside brackets, or after an
 * operator still wanting its operand, a line goes on), or at a ';'. Types
 * are expressions, as rain's are ([3] i64, ^T, Holder⟨f32⟩, struct {...}),
 * so a declaration's type is any expression. Raw strings (#"..."#,
 * ##"..."##) and here-strings (#"END ... END"#) are the scanner's, as their
 * ends depend on how they began; «...» interpolates in every string.
 */

const PREC = {
  or: 1,
  and: 2,
  compare: 3,
  add: 4,
  multiply: 5,
  cast: 7,
  unary: 8,
  postfix: 9,
};

const sep = (rule, by) => optional(seq(rule, repeat(seq(by, rule)), optional(by)));
const sep1 = (rule, by) => seq(rule, repeat(seq(by, rule)), optional(by));
// (one or more with no comma after the last, so a line ending in one goes on)
const list = (rule) => seq(rule, repeat(seq(',', rule)));

module.exports = grammar({
  name: 'rain',

  externals: $ => [
    $._newline,
    $._raw_string_start,
    $.raw_string_content,
    $._raw_string_end,
    $.here_string_start,
    $.here_string_content,
    $._here_string_end,
    $.block_comment,
    $._program_keyword,
    $._module_keyword,
    $._shader_keyword,
    $._interface_keyword,
    $._with_keyword,
    $.string_content,
    // operator+, operator==, operator«», operator[] (and operator[]*,
    // operator[]=), operator?: an operator's procedure, where :: follows (else
    // operator is a name: operator= 1, if operator== wanted).
    $.operator_name,
    $._error_sentinel,
  ],

  extras: $ => [/[ \t\r\n\f\uFEFF]/, $.comment, $.block_comment],

  word: $ => $.identifier,

  supertypes: $ => [$._statement, $._expression],

  conflicts: $ => [
    [$._names, $._primary],
    [$._primary, $.variadic],
    [$._primary, $.qualified_name],
    [$._names, $.label],
    [$._primary, $.inline_parameters],
    [$._then, $.several_assigned],
  ],

  rules: {
    source_file: $ => repeat(choice($._statement, $._terminator)),

    _terminator: $ => choice($._newline, ';'),

    comment: _ => token(seq('//', /[^\n]*/)),

    //- statements

    _statement: $ => choice(
      $.constant_declaration,
      $.variable_declaration,
      alias($.several_declared, $.variable_declaration),
      $.assignment,
      alias($.several_assigned, $.assignment),
      $.expression_statement,
      $.if_statement,
      $.while_statement,
      $.loop_statement,
      $.for_statement,
      $.return_statement,
      $.break_statement,
      $.continue_statement,
      $.fail_statement,
      $.defer_statement,
      $.yield_statement,
      $.with_statement,
      $.unreachable_statement,
      $.compile_if,
      $.block,
      $.arena_block,
      $.preset,
      // (a program's declaration with no name of its own: program { ... }. Only
      // a file's top level has one, but saying so doubles the parser.)
      $.program_type,
    ),

    block: $ => seq('{', repeat(choice($._statement, $._terminator)), '}'),

    // `scratch { ... }: what the block makes, in that arena.
    arena_block: $ => seq($.arena, $.block),
    // `scratch f(), and an arena that's a field, `writer.memory f()
    arena: $ => seq('`', field('name', $.identifier), repeat(seq(token.immediate('.'), alias(token.immediate(/[A-Za-z_][A-Za-z0-9_]*/), $.identifier)))),

    _names: $ => sep1(seq(optional('*'), choice($.identifier, alias('unreachable', $.identifier), $.operator_name, $.qualified_name)), ','),

    // name :: value, and name : type : value; a distinct type's
    // #base_operators(+, -) after its base; and a #notice after its value (a
    // library's, a type's, a constant's: a procedure's is after its signature).
    constant_declaration: $ => prec.right(seq(
      field('name', $._names),
      choice('::', seq(':', field('type', $._expression), ':')),
      optional($.global),
      // (a module, program, shader or interface only as a declaration's value,
      // so module, program and shader are names everywhere else: if x <= module { })
      field('value', choice($._value, $.module_type, $.program_type, $.shader_type, $.interface_type)),
      repeat($.base_operators),
      optional($.notice),
    )),

    // #notice X: a licence or credit a program that uses the declaration carries.
    notice: $ => prec.right(seq('#notice', field('value', $._expression))),

    // #base_operators(+, -, %): the base type's operators a distinct type
    // keeps (comparisons always), bare operators, not expressions.
    base_operators: $ => seq(
      '#base_operators',
      token.immediate('('),
      sep(alias(choice('+', '-', '*', '/', '%', '%%', '&', '|', '~', '<<', '>>', '<<<', '>>>', '++', '--'), $.operator), ','),
      ')',
    ),

    // #global: a name written bare by the modules that import it.
    global: _ => '#global',

    // name := value, *name := value, name: type (= value), name: type in arena;
    // a field of a struct too, with its directives and notes.
    variable_declaration: $ => prec.right(seq(
      field('name', $._names),
      choice(
        seq(':=', field('value', $._value)),
        seq(':', field('type', $._expression), optional(seq('=', field('value', $._value)))),
        // (a shader's targets: .GLSL_430, .SPIRV, the values it's made for)
        seq(':', field('type', $._expression), repeat1(seq(',', field('type', $._expression)))),
      ),
      repeat($.directive),
      optional($.notes),
    )),

    // Several at once: x, *y := 1, 2; a, b = b, a; and p, q = pair(n).
    several_declared: $ => prec.right(seq(
      field('name', $._names), ':=', field('value', $._value), repeat1(seq(',', field('value', $._value))),
    )),

    several_assigned: $ => prec.right(seq(
      field('left', $._expression), repeat1(seq(',', field('left', $._expression))), field('operator', '='), list(field('right', $._value)),
    )),

    assignment: $ => prec.right(seq(
      field('left', $._expression),
      field('operator', choice('=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '~=', '<<=', '>>=', '<<<=', '>>>=', '·=', '%%=', '++=', '--=')),
      field('right', $._value),
    )),

    // (a union's variant with no value is one too, with its notes: generate ⌈default⌋)
    expression_statement: $ => prec.right(seq($._expression, repeat($.directive), optional($.notes))),

    // What a declaration, an assignment, a return or anything in brackets can
    // be given: an expression, or an if, an #if or a block whose way through
    // gives the value, or a test of a union's variant (shape is circle).
    _value: $ => choice($._expression, $.if_statement, $.compile_if, $.block, $.fail_test),

    // if c { }, if c then s, if c (a line's end) s; or a switch, if x is {
    // case ...: }, whose cases are its body; then else.
    if_statement: $ => prec.right(seq(
      'if',
      choice(
        seq(
          field('condition', $._condition),
          choice(
            field('consequence', $.block),
            seq(choice('then', $._newline), field('consequence', choice($.block, $._then))),
          ),
        ),
        field('condition', $.switch),
      ),
      optional(seq('else', field('alternative', choice($.block, $._then)))),
    )),

    switch: $ => prec.right(seq(
      choice(
        seq(field('name', $._names), ':=', field('value', $._expression)),
        field('value', $._expression),
      ),
      'is',
      $.case_block,
    )),

    // A body with no braces: any statement but a block (an else after an if
    // that's one is the inner if's here; rain asks for braces).
    _then: $ => choice(
      $._expression,
      $.return_statement,
      $.break_statement,
      $.continue_statement,
      $.fail_statement,
      $.assignment,
      alias($.several_assigned, $.assignment),
      $.variable_declaration,
      $.yield_statement,
      $.with_statement,
      $.unreachable_statement,
      $.if_statement,
      $.while_statement,
      $.loop_statement,
      $.for_statement,
      $.defer_statement,
    ),

    // a condition, or a call's results bound (if x := f()), then what fails
    // (is name, is not name, is { case ... }).
    _condition: $ => choice(
      $._expression,
      $.binding,
      $.fail_test,
    ),

    // x := f(), and an element that may not be there, *c: in chunks[h] (or
    // c: T in ...).
    binding: $ => prec.right(seq(
      field('name', $._names),
      choice(
        seq(':=', field('value', $._expression)),
        seq(':', optional(field('type', $._expression)), 'in', field('value', $._expression)),
      ),
      optional($._is),
    )),

    fail_test: $ => prec.right(seq(field('value', $._expression), $._is)),

    _is: $ => seq('is', optional('not'), field('state', $._expression)),

    case_block: $ => seq('{', repeat(choice($.case_clause, $._terminator)), '}'),

    case_clause: $ => prec.right(seq(
      'case',
      optional(field('value', sep1($._expression, ','))),
      ':',
      repeat(choice($._statement, $._terminator)),
    )),

    while_statement: $ => seq('while', optional($.label), field('condition', $._condition), field('body', $._body)),

    loop_statement: $ => seq('loop', optional($.label), field('body', $.block)),

    // loop outer: { ... break outer ... }
    label: $ => seq(field('name', $.identifier), ':'),

    // a loop's body: a block, or a statement on the next line.
    _body: $ => choice($.block, seq($._newline, $._then)),

    for_statement: $ => seq(
      optional('#unroll'),
      'for',
      optional('<'),
      optional(seq(field('name', $._names), ':')),
      field('over', choice($._expression, alias($.if_value, $.if_statement))),
      field('body', $._body),
    ),

    // What a for goes over, given by an if: for l: if shrunk then glyph else
    // pieces { ... }. (An if_statement there, whose branches are statements,
    // makes the parser 107,000 lines longer.)
    if_value: $ => seq(
      'if',
      field('condition', $._condition),
      choice(field('consequence', $.block), seq('then', field('consequence', $._expression))),
      'else',
      field('alternative', choice(alias($.if_value, $.if_statement), $.block, $._expression)),
    ),

    return_statement: $ => prec.right(seq('return', optional(sep1($._value, ',')))),
    break_statement: $ => prec.right(seq('break', optional(field('label', $.identifier)))),
    continue_statement: $ => prec.right(seq('continue', optional(field('label', $.identifier)))),

    // fail: name, or fail: name = detail.
    fail_statement: $ => prec.right(seq(
      'fail', ':', field('state', $.identifier), optional(seq('=', field('detail', $._value))),
    )),

    // unreachable, unreachable "why", and unreachable absent, os_error (the
    // fail states a body never fails with)
    // (a name anywhere else: unreachable: Fault_Handler)
    unreachable_statement: $ => prec.right(1, seq('unreachable', optional(choice(
      field('why', choice($.string, $.raw_string)),
      list(field('state', $.identifier)),
    )))),

    defer_statement: $ => seq('defer', choice($.block, $._then)),

    yield_statement: $ => prec.right(seq('yield', sep1($._expression, ','), optional(seq('#remove', $.block)))),

    // with x := f(), with *x := f(), with scratch.rewind(): a #with
    // procedure's call, ended as its block ends (or the block it's in, with
    // none of its own), several made at once (a comma after each), and an
    // else if for each fail state; with x := `scratch f() makes the call in
    // an arena. with is a name unless a name, or * and a name, or a
    // backtick follows it (the scanner's), so with := 3 is a variable.
    with_statement: $ => prec.right(seq(
      alias($._with_keyword, 'with'),
      // (no comma after the last, so a line ending in one goes on)
      seq(choice($.with_binding, $._expression), repeat(seq(',', choice($.with_binding, $._expression)))),
      optional(seq(
        field('body', $.block),
        optional(seq('else', field('alternative', choice($.if_statement, $.block)))),
      )),
    )),

    with_binding: $ => seq(optional('*'), field('name', $.identifier), ':=', field('value', $._expression)),

    compile_if: $ => prec.right(seq(
      '#if',
      field('condition', $._expression),
      field('consequence', $.block),
      repeat(seq('#elseif', field('condition', $._expression), field('consequence', $.block))),
      optional(seq('#else', field('alternative', $.block))),
    )),

    // A program's preset: release { mode: .RELEASE }
    preset: $ => prec(1, seq(field('name', $.identifier), $.block)),

    //- expressions

    _expression: $ => choice(
      $.binary_expression,
      $.unary_expression,
      $.cast_expression,
      $.arena_expression,
      $.inline_expression,
      $._primary,
    ),

    binary_expression: $ => {
      const table = [
        [PREC.or, choice('or', '||')],
        [PREC.and, choice('and', '&&')],
        [PREC.compare, choice('==', '!=', '<', '<=', '>', '>=', 'in')],
        [PREC.add, choice('+', '-', '++', '--', '|', '~')],
        [PREC.multiply, choice('*', '/', '%', '%%', '<<', '>>', '<<<', '>>>', '&', '·')],
      ];
      return choice(...table.map(([p, op]) => prec.left(p, seq(
        field('left', $._expression),
        field('operator', op),
        field('right', $._expression),
      ))));
    },

    // -x !x ~x ^x (an address, or a pointer type), *T (a parameter's type),
    // $T and $$text (known while compiling), ..x, and the array types.
    unary_expression: $ => prec(PREC.unary, choice(
      seq(field('operator', choice('-', '!', '~', '^', '*', '$', '$$', '..')), field('operand', $._expression)),
      seq($.array_type_prefix, field('element', $._expression)),
    )),

    // [3], [Key], [..], and a size an if gives: [if both then n else 0] i64
    array_type_prefix: $ => seq('[', optional(choice($._expression, $.if_statement, '..')), ']'),

    // T'x and T''x (unchecked).
    cast_expression: $ => prec.right(PREC.cast, seq(
      field('type', $._expression),
      field('operator', choice("'", "''")),
      field('value', $._expression),
    )),

    arena_expression: $ => prec(PREC.unary, seq($.arena, $._expression)),

    // #inline f(x): the call's callee's body in its place
    inline_expression: $ => prec(PREC.unary, seq('#inline', field('call', $._expression))),

    _primary: $ => choice(
      $.identifier,
      alias('unreachable', $.identifier),
      $.number,
      $.string,
      $.raw_string,
      $.here_string,
      $.true,
      $.false,
      $.null,
      $.enum_value,
      $.literal,
      $.parenthesized_expression,
      $.call_expression,
      $.parameterised_type,
      $.index_expression,
      $.member_expression,
      $.dereference_expression,
      $.procedure,
      $.struct_type,
      $.union_type,
      $.enum_type,
      $.directive,
      $.import,
      $.count,
    ),

    parenthesized_expression: $ => seq('(', $._value, ')'),

    call_expression: $ => prec(PREC.postfix, seq(field('function', $._primary), field('arguments', $.arguments))),

    arguments: $ => seq('(', sep(choice($._value, $.named_argument, $.spread, $.inline_procedure), ','), ')'),

    // Vector2⟨f32⟩, Table⟨string, i64⟩: a type with its parameters given; and
    // a thread's, by what its join gives, Thread⟨-> i64⟩
    parameterised_type: $ => prec(PREC.postfix, seq(field('type', $._primary), field('arguments', $.type_arguments))),
    type_arguments: $ => seq('⟨', sep(choice($._value, $.named_argument), ','), optional(seq('->', sep($.result, ','))), '⟩'),

    // (a, b) { a.age < b.age }: a procedure written where it's given, its
    // parameters' types the procedure type's it's given for
    inline_procedure: $ => seq(field('parameters', $.inline_parameters), field('body', $.block)),
    inline_parameters: $ => seq('(', list($.identifier), ')'), // (with none, () { }, it's a procedure)

    // an array's elements as arguments: f(items..)
    spread: $ => seq($._expression, '..'),

    named_argument: $ => seq(field('name', $.identifier), ':', field('value', choice($._value, $.spread, $.inline_procedure))),

    index_expression: $ => prec(PREC.postfix, seq(
      field('object', $._primary),
      '[',
      choice(field('index', $._value), $.slice),
      ']',
    )),

    slice: $ => seq(optional(field('from', $._value)), ':', optional(field('to', $._value))),

    member_expression: $ => prec(PREC.postfix, seq(
      field('object', $._primary),
      '.',
      optional('$'),
      field('member', $.identifier),
    )),

    dereference_expression: $ => prec(PREC.postfix, seq(field('pointer', $._primary), '^')),

    // .NAME, an enum's value; .name(value), a union's.
    enum_value: $ => prec(PREC.postfix + 1, seq('.', field('name', $.identifier))),

    // ⦃...⦄, or T⦃...⦄; an array's or a view's elements ⟦...⟧, or T⟦...⟧
    literal: $ => prec(PREC.postfix, seq(
      optional(field('type', $._primary)),
      choice(
        seq('⦃', sep(choice($._value, $.named_argument), ','), '⦄'),
        seq('⟦', sep(choice($._value, $.named_argument), ','), '⟧'),
      ),
    )),

    // # inside an index: the count of what's indexed.
    count: _ => '#',

    //- procedures and types

    procedure: $ => prec.right(seq(
      optional(field('kind', choice('#for', '#with', '#signature'))),
      field('parameters', $.parameters),
      optional(field('fail_states', $.fail_states)),
      repeat(choice($.directive, $.foreign, $.c_directive, $.notice)),
      optional(field('body', $.block)),
    )),

    parameters: $ => seq(
      '(',
      sep(choice($.parameter, $.variadic), ','),
      optional(seq('->', sep($.result, ','))),
      ')',
    ),

    // struct⟨T: Type, N: i64 = 4⟩: the parameters a struct's type takes.
    type_parameters: $ => seq('⟨', sep($.parameter, ','), '⟩'),

    // name: T, with its directives after its type (#into list, #kept,
    // #reference) and before its default, as rain reads them.
    parameter: $ => prec.right(seq(
      optional(choice('$', '$$')),
      field('name', $.identifier),
      choice(
        seq(':', field('type', $._expression), repeat($.directive), optional(seq('=', field('default', $._expression)))),
        seq(':=', field('default', $._expression)),
      ),
      // a shader's resource's notes, textures: Shader.Texture_2D_Table(f32) ⌈set: 1⌋
      optional($.notes),
    )),

    variadic: $ => prec.right(seq(
      '..',
      optional(seq(field('name', $.identifier), optional(seq(':', field('type', $._expression))))),
      repeat($.directive),
    )),

    // (-> *value: T, the place an operator[]* or operator[]= gives)
    result: $ => choice(
      seq(optional('*'), field('name', $.identifier), ':', field('type', $._expression)),
      field('type', $._expression),
    ),

    fail_states: $ => seq('[', sep($.fail_state, ','), ']'),

    fail_state: $ => seq(field('name', $.identifier), optional(seq(':', field('type', $._expression)))),

    struct_type: $ => prec.right(seq(
      'struct',
      optional(field('parameters', $.type_parameters)),
      repeat(choice($.directive, $.c_directive)),
      optional(seq(
        field('bases', sep1(choice($.identifier, $.qualified_name), ',')),
        repeat(choice($.directive, $.c_directive)),
      )),
      field('body', $.block),
    )),

    qualified_name: $ => seq(field('module', $.identifier), '.', field('name', $.identifier)),

    // union { ... }, union⟨T: Type⟩ { ... }, and a narrowed union, some of
    // another's variants: union Event { key_down; typed }
    union_type: $ => prec.right(seq(
      'union',
      optional(field('base', choice($.identifier, $.qualified_name))),
      optional(field('parameters', $.type_parameters)),
      repeat($.directive),
      field('body', $.block),
      optional($.stable),
    )),

    // #stable after an enum's or a union's }: its values kept in order by a
    // hash rain writes, #stable(0x9008_C480_8B48_8945) (or #stable alone).
    stable: $ => prec.right(seq('#stable', optional(seq(token.immediate('('), field('hash', $._expression), ')')))),

    enum_type: $ => prec.right(seq(
      'enum',
      optional('flags'),
      // enum u8, or enum flags [4] u64 for more than 64 flags.
      optional(field('backing', choice($.identifier, $.enum_words))),
      repeat($.directive),
      field('body', $.block),
      optional($.stable),
    )),

    enum_words: $ => seq($.array_type_prefix, $.identifier),

    module_type: $ => prec.right(seq(
      optional('#libc'),
      alias($._module_keyword, 'module'),
      optional(field('parameters', $.parameters)),
      optional(seq('implements', sep1(field('interface', $._expression), ','))),
      optional($.notice),
      field('body', $.block),
    )),

    // interface { ... }: what a module that implements it declares ('rain's TODO 99)
    interface_type: $ => seq(alias($._interface_keyword, 'interface'), field('body', $.block)),

    program_type: $ => seq(optional('#libc'), alias($._program_keyword, 'program'), field('body', $.block)),

    // shader { vertex: place; fragment: shade }, shader(LIGHTS: i64 = 4) { ... }
    shader_type: $ => seq(alias($._shader_keyword, 'shader'), optional(field('parameters', $.parameters)), field('body', $.block)),

    // #import Name, #import Name(PARAMETER: value), as a statement or a
    // named import's value.
    import: $ => prec.right(seq('#import', field('module', $._expression))),

    // #name, with arguments (#cpu(.AVX2), #c(pack: 1), #assert(...)) or a
    // string or name after it (#data "file", #foreign libc).
    directive: $ => prec.right(seq(
      field('name', $.directive_name),
      optional(choice(
        field('arguments', alias($._directive_arguments, $.arguments)),
        field('value', choice($.string, $.raw_string, $.here_string, $.identifier)),
      )),
    )),

    // #c, and #c(pack: N) or #c (pack: N): C's layout or calls.
    c_directive: $ => prec.right(seq('#c', optional(alias($._spaced_arguments, $.arguments)))),

    _spaced_arguments: $ => seq('(', sep(choice($._expression, $.named_argument), ','), ')'),

    // #foreign libc: a procedure from a library, named; and its C name if
    // that's another, #foreign kernel "GetTickCount64" (or a raw string).
    foreign: $ => prec.right(seq(
      '#foreign',
      optional(field('library', $.identifier)),
      optional(field('name', choice($.string, $.raw_string))),
    )),

    _directive_arguments: $ => seq(token.immediate('('), sep(choice($._expression, $.named_argument), ','), ')'),

    // #sealed, and an id, #13: a struct's field's, or its header's highest.
    directive_name: _ => /#([A-Za-z_][A-Za-z0-9_]*|[1-9][0-9]*)/,

    // ⌈json: "full_name", skip⌋: notes for code to read.
    notes: $ => seq('⌈', sep(choice($.identifier, $.named_argument), ','), '⌋'),

    //- strings

    string: $ => seq(
      '"',
      repeat(choice($.string_content, $.escape_sequence, $.interpolation)),
      token.immediate('"'),
    ),

    escape_sequence: _ => token.immediate(choice(
      /\\x[0-9A-Fa-f]{2}/,
      /\\u\{[0-9A-Fa-f]{1,6}\}/,
      /\\[^xu]/,
      '««',
    )),

    // «value» or «value, ⦃options⦄»
    interpolation: $ => seq('«', field('value', $._value), optional(seq(',', field('options', $._expression))), '»'),

    raw_string: $ => seq($._raw_string_start, repeat(choice($.raw_string_content, $.interpolation)), $._raw_string_end),

    here_string: $ => seq($.here_string_start, repeat(choice($.here_string_content, $.interpolation)), $._here_string_end),

    //- the rest

    number: _ => token(choice(
      /0x[0-9A-Fa-f_]+/,
      /0b[01_]+/,
      /0o[0-7_]+/,
      /[0-9][0-9_]*\.[0-9][0-9_]*([eE][+-]?[0-9]+)?/,
      /[0-9][0-9_]*[eE][+-]?[0-9]+/,
      /[0-9][0-9_]*/,
    )),

    true: _ => 'true',
    false: _ => 'false',
    null: _ => 'null',

    identifier: _ => /[A-Za-z_][A-Za-z0-9_]*/,
  },
});
