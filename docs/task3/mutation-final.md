# Мутаційне тестування — після підсилення

Тести: `tests/unit/split.test.ts`. Покриття: **100 % рядків і гілок**. Відтворити: `make mutation`.

## src/modules/expenses/split.ts

Бал мутацій: **97.91 %** — убито 187, таймаут 0, вижило 4, без покриття 0 (усього 191).

| #   | Рядок | Мутатор               | Було                                                                                | Стало                         |
| --- | ----- | --------------------- | ----------------------------------------------------------------------------------- | ----------------------------- |
| 49  | 56    | ArithmeticOperator    | `const order = [...exact].sort((a, b) => b.tail - a.tail \|\| a.index - b.index);`  | `a.index + b.index`           |
| 64  | 70    | ConditionalExpression | `typeof value === 'number' && Number.isFinite(value)`                               | `true`                        |
| 113 | 107   | ConditionalExpression | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {` | `false`                       |
| 151 | 121   | EqualityOperator      | `if (Math.abs(sum - 100) > 1e-9)`                                                   | `Math.abs(sum - 100) >= 1e-9` |
