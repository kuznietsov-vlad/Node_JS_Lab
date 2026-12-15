# spec — Dilymo, Завдання 2: сценарії на статиці → PostgreSQL

**Намір (студент).** Реалізувати всі основні сценарії через HTTP API: створення користувача й
групи, додавання учасників, витрати з різними типами поділу, баланси, погашення боргу, вихід
із групи. Спершу на статичних даних, потім на PostgreSQL зі схемою
[`db/migrations/001_init.sql`](../../db/migrations/001_init.sql) (3NF/BCNF, індекси, view балансів).
Помилки й крайові випадки повертаються з визначеними HTTP-статусами.

**Поза обсягом:** автентифікація (користувач — заголовок `X-User-Id`), редагування витрат,
кілька валют в одній групі, видалення груп і користувачів, пошук.

> Spec Завдання 1 — [`docs/task1/spec.md`](../task1/spec.md). Обсяг більший за одну
> сторінку (`standards/spec-format.md`) через вимогу завдання описати схему, запити й помилки.

## Рішення студента

Питання знайдено прогоном сценаріїв на PostgreSQL 16; рішення — студента. Схема змінюється
міграцією [`db/migrations/002_membership_and_idempotency.sql`](../../db/migrations/002_membership_and_idempotency.sql).

| #   | Питання                                            | Рішення                                                                                                                                                                                                                                                                                             |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Вихід із групи падав на FK `ON DELETE RESTRICT`    | м'який вихід: `left_at = now()`, повернення — `left_at = NULL`; тригери й `group_balances` враховують лише активних (`left_at IS NULL`) — ті, хто вийшов, не беруть участі в нових витратах і переказах                                                                                             |
| Q2  | Нульова частка                                     | дозволена; витрата `> 0`, учасників ≥ 1, Σ часток = сума                                                                                                                                                                                                                                            |
| Q3  | Округлення `percent` / `shares`                    | метод найбільшого залишку: `floor` у копійках, залишок по +1 коп. найбільшим дробовим хвостам, нічия — раніше в списку; `percent`: Σ = 100, `shares`: усі ≥ 0 і Σ > 0                                                                                                                               |
| Q4  | Ідемпотентність                                    | таблиця `idempotency_keys`, PK `(scope, idempotency_key)`; для POST витрат і переказів із заголовком `Idempotency-Key`; ключ і відповідь пишуться в тій самій транзакції; дубль із тим самим тілом → збережена відповідь, той самий ключ з іншим тілом → `409`                                      |
| Q5  | Email з великими літерами                          | нормалізація в коді `trim().toLowerCase()`; CHECK у БД — страховка                                                                                                                                                                                                                                  |
| Q6  | Гонки в межах групи                                | `SELECT id FROM groups WHERE id = $1 FOR UPDATE` на початку транзакції виходу, створення/видалення витрати й переказу — операції однієї групи йдуть по черзі                                                                                                                                        |
| Q7  | Видалення витрати                                  | лишаємо: лише платник або творець групи (`403`); лише якщо всі учасники витрати активні, інакше `409`; під блокуванням групи                                                                                                                                                                        |
| Q8  | Залежності й business-process ID                   | ресурси (БД, репозиторії, сервіси) збираються один раз у `createApp` і передаються у фабрики; на кожен запит — `AsyncLocalStorage` у корені роутера: `businessProcessId` з `X-Request-Id` або новий UUID, користувач з `X-User-Id`; логер сам читає ID з контексту для кожного рядка, включно з SQL |
| Q9  | Видалення вже погашеної витрати дає зворотний борг | норма: це журнал операцій; переплата перекривається наступними витратами чи зворотним переказом; заборона видалення через будь-який переказ — надмірна                                                                                                                                              |
| Q10 | SQL і драйвер                                      | `postgres` (postgres.js) — tagged templates з коробки, 0 залежностей; adr/0007                                                                                                                                                                                                                      |
| Q11 | HTTP-шар                                           | власний роутер + ручна валідація; Fastify не беремо — роздуває `node_modules` і ламає поточну структуру під `boundaries.json`                                                                                                                                                                       |
| Q12 | Статуси                                            | підтверджено: 401 без `X-User-Id`; 409 — зайнятий email і вже наявний учасник; 503 — БД недоступна; ≤ 3 ретраї на `40001`/`40P01`                                                                                                                                                                   |

## Схема БД

Повний SQL — `db/migrations/001_init.sql`. Гроші — `BIGINT` у мінорних одиницях.

```mermaid
erDiagram
  users ||--o{ group_members : ""
  groups ||--o{ group_members : ""
  currencies ||--o{ groups : ""
  group_members ||--o{ expenses : "paid_by (група, юзер)"
  split_types ||--o{ expenses : ""
  expenses ||--|{ expense_splits : ""
  users ||--o{ expense_splits : ""
  group_members ||--o{ settlements : "from / to (група, юзер)"
```

| Таблиця                 | Ключ                    | Інваріанти в БД                                                                                                      |
| ----------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `users`                 | `id`                    | `email` унікальний і нормалізований; `name` не порожній                                                              |
| `groups`                | `id`                    | валюта з `currencies`; `created_by` → `users`                                                                        |
| `group_members`         | `(group_id, user_id)`   | — (див. Q1)                                                                                                          |
| `expenses`              | `id`                    | `amount > 0`; платник — учасник групи (складений FK)                                                                 |
| `expense_splits`        | `(expense_id, user_id)` | `amount >= 0` (Q2); учасник групи (тригер, Q6); **Σ часток = сума** — відкладений тригер, перевіряється при `COMMIT` |
| `settlements`           | `id`                    | `amount > 0`; `from ≠ to`; обидва — учасники (складені FK)                                                           |
| `group_balances` (view) | —                       | `net` кожного учасника одним запитом; Σ `net` групи = 0                                                              |

## Сценарії, API і ключові запити

Усі запити, крім `POST /users`, вимагають `X-User-Id`. Тіла — JSON. Кожна операція запису —
одна транзакція.

**S1. Створити користувача** — `POST /users {email, name}` → `201 {id, email, name}`. Email
нормалізується в коді (Q5).
`INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id, email, name, created_at`

**S2. Створити групу** — `POST /groups {name, currency?}` → `201`. Автор автоматично стає учасником (схема цього не робить):

```sql
BEGIN;
INSERT INTO groups (name, currency_code, created_by) VALUES ($1, $2, $3) RETURNING id;
INSERT INTO group_members (group_id, user_id) VALUES ($id, $3);
COMMIT;
```

**S3. Додати учасника** — `POST /groups/:groupId/members {userId}` → `201`. Додавати може лише активний учасник.
Той, хто вийшов, повертається (Q1); вже активний → `409 already_member`:

```sql
INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)
ON CONFLICT (group_id, user_id) DO UPDATE SET left_at = NULL, joined_at = now()
  WHERE group_members.left_at IS NOT NULL
RETURNING user_id;                                   -- 0 рядків → already_member
```

**S4. Створити витрату** — `POST /groups/:groupId/expenses` → `201 {id, amount, splits[]}`.

```jsonc
{ "paidBy": "…", "title": "Таксі", "amount": 90000, "splitType": "equal",
  "participants": ["…"] }                                    // equal
  "splits": [{ "userId": "…", "amount": 30000 }]               // exact
  "splits": [{ "userId": "…", "percent": 30 }]                 // percent, Σ = 100
  "splits": [{ "userId": "…", "weight": 2 }]                   // shares, ваги > 0
```
Сервіс перетворює вхід на частки в копійках (`equal` — правило Завдання 1; `percent`/`shares` — найбільший залишок, Q3)
і перевіряє Σ **до** БД; тригер — страховка.

```sql
BEGIN;
SELECT id FROM groups WHERE id = $1 FOR UPDATE;          -- Q6
INSERT INTO idempotency_keys ... ON CONFLICT DO NOTHING; -- Q4, якщо є Idempotency-Key
INSERT INTO expenses (group_id, paid_by, title, amount, split_type) VALUES ($1,$2,$3,$4,$5) RETURNING id;
INSERT INTO expense_splits (expense_id, user_id, amount)
  SELECT $id, unnest($6::uuid[]), unnest($7::bigint[]);   -- один запит на всі частки, без N+1
COMMIT;                                                   -- тут спрацьовує перевірка Σ часток
```

**S5. Баланси** — `GET /groups/:groupId/balances` → `200 {balances: [{userId, net}], transfers: [{from, to, amount}]}`.
`SELECT user_id, net FROM group_balances WHERE group_id = $1` — один запит; план переказів
рахується в сервісі (жадібно, Завдання 1). Нічого не записується. `EXPLAIN` на PostgreSQL 16:
фільтр `group_id` доходить до всіх гілок view, використовуються `idx_expenses_group_payer_amount`
і `idx_settlements_group_created` — повного сканування таблиць немає.

**S6. Погасити борг** — `POST /groups/:groupId/settlements {fromUserId, toUserId, amount}` → `201`.
Під блокуванням групи (Q6), з ідемпотентністю (Q4):
`INSERT INTO settlements (group_id, from_user_id, to_user_id, amount) VALUES ($1,$2,$3,$4) RETURNING id`

**S7. Вийти з групи** — `POST /groups/:groupId/leave` → `204`. Залежить від **Q1**; для варіанта (а):

```sql
BEGIN;
SELECT 1 FROM group_members
 WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL FOR UPDATE;  -- нема рядка → 403
SELECT net FROM group_balances WHERE group_id = $1 AND user_id = $2;    -- ≠ 0 → ROLLBACK, 409
UPDATE group_members SET left_at = now() WHERE group_id = $1 AND user_id = $2;
COMMIT;
```
Блокування групи (Q6) ставить у чергу всі операції, що змінюють баланс, тож він не зміниться між
перевіркою й виходом.

**S8. Видалити витрату** — `DELETE /groups/:groupId/expenses/:expenseId` → `204` (Q7):

```sql
BEGIN;
SELECT id, created_by FROM groups WHERE id = $1 FOR UPDATE;
SELECT paid_by FROM expenses WHERE id = $2 AND group_id = $1;     -- нема → 404; не платник і не творець → 403
SELECT 1 FROM expense_splits es JOIN group_members gm
  ON gm.group_id = $1 AND gm.user_id = es.user_id
 WHERE es.expense_id = $2 AND gm.left_at IS NOT NULL LIMIT 1;     -- є → 409 participant_left
DELETE FROM expenses WHERE id = $2;                               -- частки — каскадом
COMMIT;
```

**Ідемпотентність (Q4).** `scope` = `<userId>:<метод> <фактичний шлях>` (шлях містить `groupId`: той самий ключ у різних
групах — різні операції);
`request_hash` = SHA-256 тіла. Паралельний дубль чекає на унікальному індексі, доки перша
транзакція не завершиться, потім читає збережену відповідь.

## Помилки й крайові випадки

Принцип — правило студента з Завдання 1: стандартна семантика HTTP, `500` лише для непередбаченого.
Нові випадки підтверджено студентом (Q12).

| Випадок                                                                               | Код                    | HTTP                                                        |
| ------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------- |
| Тіло не JSON                                                                          | `invalid_json`         | 400                                                         |
| Немає обов'язкового поля, невідомий `splitType`/валюта, повтор учасника, переказ собі | `invalid_input`        | 400                                                         |
| Сума ≤ 0; Σ часток ≠ сума; Σ відсотків ≠ 100                                          | `invalid_amount`       | 400                                                         |
| Немає або некоректний `X-User-Id`                                                     | `unauthenticated`      | 401                                                         |
| Ініціатор, платник чи учасник частки — не учасник групи                               | `not_a_member`         | 403                                                         |
| Групи чи користувача не існує                                                         | `not_found`            | 404                                                         |
| Email уже зайнятий (`23505`)                                                          | `email_taken`          | 409                                                         |
| Учасник уже в групі (`23505`)                                                         | `already_member`       | 409                                                         |
| Вихід із ненульовим балансом                                                          | `non_zero_balance`     | 409                                                         |
| Дублікат запиту з тим самим ключем і тілом (Q4)                                       | —                      | збережена відповідь першого запиту (`201`)                  |
| Той самий ключ, інше тіло (Q4)                                                        | `idempotency_conflict` | 409                                                         |
| Видаляє не платник і не творець групи (Q7)                                            | `forbidden`            | 403                                                         |
| Видалення, коли учасник витрати вийшов (Q7)                                           | `participant_left`     | 409                                                         |
| Учасник, що вийшов, у новій витраті чи переказі (Q1)                                  | `not_a_member`         | 403                                                         |
| Обмеження БД, яке пропустила перевірка сервісу (гонка): `23503`/`23514`               | `conflict`             | 409                                                         |
| Конфлікт серіалізації / дедлок (`40001`, `40P01`)                                     | —                      | ретрай транзакції ≤ 3 разів, потім 503                      |
| БД недоступна / таймаут з'єднання                                                     | `db_unavailable`       | 503 + `Retry-After`                                         |
| На старті БД недоступна                                                               | —                      | процес падає одразу (`SELECT now()` при ініціалізації пулу) |
| Непередбачена помилка                                                                 | `internal_error`       | 500, у лог зі stack trace і business-process ID             |

## Критерії прийняття

- [x] Q1–Q8 вирішено студентом.
- [x] Q9–Q12 вирішено студентом.
- [x] Рішення Q8, Q10, Q11 записано в ADR (`adr/0007`–`0009`).
- [ ] S1–S7 працюють через HTTP на статичних даних (етап 1), потім на PostgreSQL (етап 2) — ті самі тести API.
- [ ] SQL і транзакції лише в репозиторіях; роути знають лише HTTP (перевіряє `npm run boundaries`).
- [ ] Кожен рядок логу, включно з SQL і його результатом, містить business-process ID.
- [ ] Один глобальний обробник помилок; усі випадки з таблиці покриті тестами.
- [ ] Немає N+1: баланс — 1 запит, частки — 1 вставка.
- [ ] Локальна БД ізольована: не порти 5432–5434, окрема база на прогін тестів.
