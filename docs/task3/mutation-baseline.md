# Мутаційне тестування — базовий прогін (до підсилення)

Тести: `tests/unit/contracts.test.ts`, `tests/integration/validation.test.ts`, `tests/integration/api-memory.test.ts` — усе, що торкалося `split.ts` до Завдання 3. Покриття цими тестами: 97.14 % рядків, **85 % гілок**.

Конфіг: `stryker.baseline.config.json`. Відтворити: `npx stryker run stryker.baseline.config.json`.

## src/modules/expenses/split.ts

Бал мутацій: **72.77 %** — убито 137, таймаут 2, вижило 52, без покриття 0 (усього 191).

| #   | Рядок | Мутатор               | Було                                                                                              | Стало                                                                        |
| --- | ----- | --------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 11  | 26    | StringLiteral         | `if (new Set(ids).size !== ids.length) invalidInput('participants must not contain duplicates');` | `""`                                                                         |
| 14  | 33    | ConditionalExpression | `if (participantIds.length === 0) invalidInput('at least one participant required');`             | `false`                                                                      |
| 17  | 33    | StringLiteral         | `if (participantIds.length === 0) invalidInput('at least one participant required');`             | `""`                                                                         |
| 38  | 53    | ArithmeticOperator    | `return { userId: w.userId, index, floor, tail: value - floor };`                                 | `value + floor`                                                              |
| 49  | 56    | ArithmeticOperator    | `const order = [...exact].sort((a, b) => b.tail - a.tail \|\| a.index - b.index);`                | `a.index + b.index`                                                          |
| 61  | 70    | ConditionalExpression | `typeof value === 'number' && Number.isFinite(value)`                                             | `true`                                                                       |
| 63  | 70    | LogicalOperator       | `typeof value === 'number' && Number.isFinite(value)`                                             | `typeof value === 'number' \|\| Number.isFinite(value)`                      |
| 64  | 70    | ConditionalExpression | `typeof value === 'number' && Number.isFinite(value)`                                             | `true`                                                                       |
| 67  | 72    | StringLiteral         | `: invalidInput(`"${field}" must be a number`);`                                                  | ````                                                                         |
| 75  | 85    | ConditionalExpression | `if (!Array.isArray(participants) \|\| participants.length === 0) {`                              | `false`                                                                      |
| 76  | 85    | LogicalOperator       | `if (!Array.isArray(participants) \|\| participants.length === 0) {`                              | `!Array.isArray(participants) && participants.length === 0`                  |
| 78  | 85    | ConditionalExpression | `if (!Array.isArray(participants) \|\| participants.length === 0) {`                              | `false`                                                                      |
| 80  | 85    | BlockStatement        | `if (!Array.isArray(participants) \|\| participants.length === 0) {`                              | `{}`                                                                         |
| 81  | 86    | StringLiteral         | `return invalidInput('"participants" must be a non-empty array');`                                | `""`                                                                         |
| 88  | 97    | LogicalOperator       | `if (!Array.isArray(raw) \|\| raw.length === 0)`                                                  | `!Array.isArray(raw) && raw.length === 0`                                    |
| 87  | 97    | ConditionalExpression | `if (!Array.isArray(raw) \|\| raw.length === 0)`                                                  | `false`                                                                      |
| 90  | 97    | ConditionalExpression | `if (!Array.isArray(raw) \|\| raw.length === 0)`                                                  | `false`                                                                      |
| 92  | 98    | StringLiteral         | `return invalidInput('"splits" must be a non-empty array');`                                      | `""`                                                                         |
| 94  | 99    | ConditionalExpression | `if (raw.length > 100) return invalidInput('"splits" must have at most 100 items');`              | `false`                                                                      |
| 95  | 99    | EqualityOperator      | `if (raw.length > 100) return invalidInput('"splits" must have at most 100 items');`              | `raw.length >= 100`                                                          |
| 97  | 99    | StringLiteral         | `if (raw.length > 100) return invalidInput('"splits" must have at most 100 items');`              | `""`                                                                         |
| 101 | 102   | CallExpression        | `assertUnique(ids);`                                                                              | `;`                                                                          |
| 109 | 107   | ConditionalExpression | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {`               | `false`                                                                      |
| 110 | 107   | LogicalOperator       | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {`               | `(typeof value !== 'number' \|\| !Number.isSafeInteger(value)) && value < 0` |
| 112 | 107   | LogicalOperator       | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {`               | `typeof value !== 'number' && !Number.isSafeInteger(value)`                  |
| 111 | 107   | ConditionalExpression | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {`               | `false`                                                                      |
| 113 | 107   | ConditionalExpression | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {`               | `false`                                                                      |
| 117 | 107   | ConditionalExpression | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {`               | `false`                                                                      |
| 120 | 107   | BlockStatement        | `if (typeof value !== 'number' \|\| !Number.isSafeInteger(value) \|\| value < 0) {`               | `{}`                                                                         |
| 121 | 108   | StringLiteral         | `return invalidAmount('"splits[].amount" must be a non-negative integer');`                       | `""`                                                                         |
| 129 | 113   | StringLiteral         | `if (sum !== amount) invalidAmount(`sum of splits (${sum}) must equal amount (${amount})`);`      | ````                                                                         |
| 136 | 118   | StringLiteral         | `const percents = items.map((item) => finiteNumber(item.percent, 'splits[].percent'));`           | `""`                                                                         |
| 139 | 119   | MethodExpression      | `if (percents.some((p) => p < 0)) invalidAmount('"percent" must be >= 0');`                       | `percents.every(p => p < 0)`                                                 |
| 138 | 119   | ConditionalExpression | `if (percents.some((p) => p < 0)) invalidAmount('"percent" must be >= 0');`                       | `false`                                                                      |
| 140 | 119   | ArrowFunction         | `if (percents.some((p) => p < 0)) invalidAmount('"percent" must be >= 0');`                       | `() => undefined`                                                            |
| 142 | 119   | ConditionalExpression | `if (percents.some((p) => p < 0)) invalidAmount('"percent" must be >= 0');`                       | `false`                                                                      |
| 143 | 119   | EqualityOperator      | `if (percents.some((p) => p < 0)) invalidAmount('"percent" must be >= 0');`                       | `p <= 0`                                                                     |
| 146 | 119   | StringLiteral         | `if (percents.some((p) => p < 0)) invalidAmount('"percent" must be >= 0');`                       | `""`                                                                         |
| 151 | 121   | EqualityOperator      | `if (Math.abs(sum - 100) > 1e-9)`                                                                 | `Math.abs(sum - 100) >= 1e-9`                                                |
| 155 | 122   | StringLiteral         | `invalidAmount(`sum of percents must be exactly 100, got ${sum}`);`                               | ````                                                                         |
| 159 | 130   | StringLiteral         | `const weights = items.map((item) => finiteNumber(item.weight, 'splits[].weight'));`              | `""`                                                                         |
| 161 | 131   | ConditionalExpression | `if (weights.some((w) => w < 0)) invalidAmount('"weight" must be >= 0');`                         | `false`                                                                      |
| 162 | 131   | MethodExpression      | `if (weights.some((w) => w < 0)) invalidAmount('"weight" must be >= 0');`                         | `weights.every(w => w < 0)`                                                  |
| 163 | 131   | ArrowFunction         | `if (weights.some((w) => w < 0)) invalidAmount('"weight" must be >= 0');`                         | `() => undefined`                                                            |
| 165 | 131   | ConditionalExpression | `if (weights.some((w) => w < 0)) invalidAmount('"weight" must be >= 0');`                         | `false`                                                                      |
| 166 | 131   | EqualityOperator      | `if (weights.some((w) => w < 0)) invalidAmount('"weight" must be >= 0');`                         | `w <= 0`                                                                     |
| 169 | 131   | StringLiteral         | `if (weights.some((w) => w < 0)) invalidAmount('"weight" must be >= 0');`                         | `""`                                                                         |
| 172 | 132   | EqualityOperator      | `if (weights.reduce((s, w) => s + w, 0) <= 0) invalidAmount('sum of weights must be > 0');`       | `weights.reduce((s, w) => s + w, 0) < 0`                                     |
| 171 | 132   | ConditionalExpression | `if (weights.reduce((s, w) => s + w, 0) <= 0) invalidAmount('sum of weights must be > 0');`       | `false`                                                                      |
| 174 | 132   | ArrowFunction         | `if (weights.reduce((s, w) => s + w, 0) <= 0) invalidAmount('sum of weights must be > 0');`       | `() => undefined`                                                            |
| 177 | 132   | StringLiteral         | `if (weights.reduce((s, w) => s + w, 0) <= 0) invalidAmount('sum of weights must be > 0');`       | `""`                                                                         |
| 181 | 140   | ConditionalExpression | `value === 'equal' \|\| value === 'exact' \|\| value === 'percent' \|\| value === 'shares';`      | `true`                                                                       |
