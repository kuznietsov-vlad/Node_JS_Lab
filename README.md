# Dilymo — облік спільних витрат у групі

Dilymo («ділимо») — HTTP API для обліку спільних витрат невеликої групи людей:
поїздка, орендована квартира, спільний подарунок. Учасники записують, хто за що
заплатив і між ким ділиться витрата. Сервіс у будь-який момент показує, хто кому
скільки винен, і пропонує мінімальний набір переказів, щоб розрахуватися.

Це наскрізний проєкт дисципліни «Розробка програмного забезпечення на платформі»
(РПЗнП): він пройде п'ять етапів — фундамент і структура → реалізація з БД →
тестування → CI/CD → перформанс і рефакторинг.

## Чому саме ця ідея

- Предметна область зрозуміла без пояснень, але має справжні інваріанти
  (сума часток = сума витрати, сума балансів групи = 0) — їх зручно перевіряти тестами.
- Є і запис (OLTP: витрати, розрахунки), і читання з агрегацією (баланси),
  і кандидати на кеш та фонові задачі — матеріал для Завдань 2 і 5.
- Обсяг контрольований: без платежів, без інтеграцій із банками.

## Як запустити

Потрібен Node.js ≥ 22.18 (див. `.nvmrc`); для PostgreSQL — Docker.

```sh
npm ci                  # install-скрипти пакетів вимкнено (.npmrc)
npm run hooks:install   # один раз після клонування: вмикає .githooks/

# Етап 1 — статичні дані в пам'яті
npm run dev             # http://localhost:3000

# Етап 2 — PostgreSQL на ізольованому порту 55432
npm run db:up
DATABASE_URL=postgres://postgres:postgres@localhost:55432/dilymo npm run db:migrate
DATABASE_URL=postgres://postgres:postgres@localhost:55432/dilymo npm run dev

# Етап 3 — як у контейнері: міграції структури на старті, потім сервер (adr/0012)
DATABASE_URL=… GIT_SHA=$(git rev-parse HEAD) node dist/cli.js start   # після npm run build
# також: migrate | indexes | data | seed

make test               # БД у Docker + усі рівні тестів (unit, інтеграційні, E2E)
make mutation           # мутаційне тестування split.ts (Stryker)
npm run check           # формат, лінтер, типи, межі, тести без БД, збірка
```

## Документи

| Що                                  | Де                                                                                            |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| Специфікація поточного завдання (4) | [`spec.md`](spec.md)                                                                          |
| Завдання 5: бейзлайн продуктивності | [`docs/task5/baseline.md`](docs/task5/baseline.md)                                            |
| Завдання 5: оптимізація й аудит     | [`docs/task5/optimization.md`](docs/task5/optimization.md), [`audit.md`](docs/task5/audit.md) |
| Завдання 5: бібліотека балансів     | [`packages/balances`](packages/balances), adr/0013                                            |
| Специфікація Завдання 3             | [`docs/task3/spec.md`](docs/task3/spec.md)                                                    |
| CI/CD                               | [`.github/workflows/ci.yml`](.github/workflows/ci.yml), adr/0011                              |
| Розгортання стейджу/проду           | [`deploy/README.md`](deploy/README.md)                                                        |
| Специфікація Завдання 1             | [`docs/task1/spec.md`](docs/task1/spec.md)                                                    |
| Специфікація Завдання 2             | [`docs/task2/spec.md`](docs/task2/spec.md)                                                    |
| Аудит Завдання 2                    | [`docs/task2/audit.md`](docs/task2/audit.md)                                                  |
| Звіт мутацій Завдання 3             | [`docs/task3/mutation-report.md`](docs/task3/mutation-report.md)                              |
| Аудит Завдання 3                    | [`docs/task3/audit.md`](docs/task3/audit.md)                                                  |
| Захист Завдання 1                   | [`DEFENSE.md`](DEFENSE.md)                                                                    |
| Архітектура                         | [`ARCHITECTURE.md`](ARCHITECTURE.md)                                                          |
| Рішення (ADR)                       | [`adr/`](adr/)                                                                                |
| Власні стандарти                    | [`standards/`](standards/)                                                                    |
| Слід роботи з AI                    | [`ai/`](ai/)                                                                                  |
