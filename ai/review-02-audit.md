# Рев'ю №2 — аудит: структура ↔ spec, топ-3 неправильні залежності

Стан: після `29b26d4`. Spec: [`spec.md`](../spec.md).

## Чи відповідає структура spec

| Пункт spec                                             | Де в коді                                                            | Стан                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------- |
| 6 модулів таблиці                                      | `src/modules/{shared,users,groups,expenses,settlements,balances}`    | ✅ збігається; зайву папку ловить `undeclared-module` |
| Залежності не ширші за таблицю, граф ацикличний        | `boundaries.json` + `npm run boundaries`                             | ✅ `boundaries: OK (19 файлів, 6 модулів)`            |
| Лише через `index.ts`                                  | правило `public-api-only`                                            | ✅                                                    |
| Інфраструктура не знає про домен                       | `src/platform/http/router.ts`                                        | ✅ правило `platform-isolation`                       |
| Сценарій 1 (поділ порівну, залишок першим за `userId`) | `ExpensesService.add`, `splitEvenly`                                 | ✅ контракт + тест інваріанту Σ                       |
| Сценарій 2 (баланси, план переказів)                   | `BalancesService.getBalances / suggestTransfers`                     | ✅ контракт                                           |
| Сценарій 3 (розрахунок)                                | `SettlementsService.record`                                          | ✅ контракт                                           |
| Сценарій 4 (вихід лише з `net = 0`)                    | `GroupsService.leave` + порт `ExitPolicy` + `src/app/exit-policy.ts` | ✅ контракт + тест адаптера                           |
| Сценарій 5 (видалення автором або платником)           | `ExpensesService.remove`, `Expense.createdBy`                        | ✅ після виправлення spec                             |
| `/health`, `/version` → SHA                            | `src/app/server.ts`, `tests/smoke.test.ts`                           | ✅                                                    |
| `platform/db`                                          | ще немає                                                             | ⏳ свідомо — Завдання 2 (spec, «поза обсягом»)        |

## Топ-3 зайві / неправильні залежності (перший вихід AI)

| #   | Залежність у першій версії                  | Чому неправильна                                                              | Виправлення                                                                                 |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | `groups → balances` (`GroupsDeps.balances`) | цикл `groups → balances → expenses → groups`                                  | порт `ExitPolicy` у `groups`, адаптер у `src/app` — spec `27bfb22`, код `e74a829`, adr/0004 |
| 2   | `balances → groups`                         | немає в таблиці spec, хоча потрібна сценарію 2 — помилка таблиці, не коду     | залежність додано в таблицю й `boundaries.json` — `27bfb22`                                 |
| 3   | `groups` отримував увесь `UsersService`     | зайва ширина: потрібен лише `get()`; ширший контракт — більше причин для змін | `Pick<UsersService, 'get'>` — `e74a829`; правило в spec — `29b26d4`                         |

**Помилка процесу:** знахідку №3 AI спершу виправив прямо в коді під час
перегенерації (`e74a829`), не змінивши spec, хоча `standards/spec-format.md` вимагає
виправляти вхід. Правило внесено в spec окремим комітом `29b26d4`.

## Зайві npm-залежності

Runtime-залежностей у `src` — 0 (перевіряє правило `external`). Dev-залежностей 3
(`standards/dependencies.md`). Від трьох кандидатів відмовилися: `tsx` (adr/0001),
ESLint-стек на 122 пакети (adr/0003), `husky` (adr/0005). `npm audit`: 0 вразливостей.

## Хук справді блокує

```text
$ git commit -m "feat(users): dirty"          # export const x:any = 1
pre-commit: format → lint → typecheck → boundaries
  × Formatter would have printed the following content:
→ коміт не створено

$ npm run boundaries                          # users імпортує expenses/expenses.types.ts
  [forbidden-dependency] src/modules/users/dirty.ts → ../expenses/expenses.types.ts

$ git commit --allow-empty -m "oops bad message"
commit-msg: заголовок не відповідає Conventional Commits
```

## Що лишилося відкритим

- `splitEvenly` мовчки прибирає дублікати `participantIds`. Spec цього не визначає: треба
  вирішити в Завданні 2 — помилка `invalid_input` чи злиття.
- Роутер перетворює будь-яку помилку на `500`; відображення `DomainError → 4xx` — Завдання 2.
