# 0013. Баланси — окрема бібліотека `@dilymo/balances` з контрактом на TypeScript і DI

- **Status:** Accepted
- **Date:** 2026-12-18
- **Рішення:** студент (`ai/task5/decisions-01.md`, `decisions-02.md`); варіанти, реалізація й виміри — AI-агент

## Context

Бейзлайн Завдання 5 (`docs/task5/baseline.md`) показав найгірший p99 і найсильніше зростання з
обсягом у `GET /groups/:id/balances`: гаряча група — 711 мс → 6 809 мс (×9.6) зі 100 тис. до 1 млн
витрат при 10 VU; запис від обсягу не залежить. Студент обрав винести модуль `balances` в окрему
бібліотеку з чистим типізованим контрактом і прокиданням ресурсів через DI.

## Decision Drivers

- Базовий модуль не знає конкретних реалізацій (БД, HTTP, контекст запиту).
- Контракт типізований і перевіряється машинно; жодного сирого JS.
- Межа тримається автоматично (CI), а не домовленістю.
- Один репозиторій і один образ (adr/0011).

## Considered Options

**Обсяг бібліотеки**

1. **Лише `balances`** — плюси: найменша межа, яку легко перевірити; мінуси: SQL-view лишається в міграціях застосунку.
2. `balances` + читання витрат і переказів — плюси: формула в одному місці; мінуси: тягне за собою половину моделі даних.

**Де межа DI**

1. **У бібліотеці лише інтерфейси й логіка; реалізації (PostgreSQL, пам'ять) — у застосунку** — плюси: бібліотека без залежностей; мінуси: застосунок пише адаптери.
2. Бібліотека містить і реалізацію PostgreSQL, отримує через DI лише підключення — плюси: менше коду в застосунку; мінуси: бібліотека знає SQL і схему.

**Пакування:** npm workspace у цьому репо vs тека зі своїм `package.json` без workspace vs окремий репозиторій.

## Decision

Обрано **лише `balances`**, **межу DI — лише інтерфейси**, **npm workspace** (рішення студента).

- `packages/balances` (`@dilymo/balances`, 0 залежностей): `contract.ts` — `MemberBalance`,
  `Transfer`, порти `BalancesRepository`, `MembershipGuard`, `BalancesDeps`, `BalancesService`;
  `service.ts` — `createBalancesService(deps)`; `transfers.ts` — `suggestTransfers`.
  Ідентифікатори параметризовані (`<GroupId, UserId>`): застосунок підставляє свої брендовані типи.
- Збірка: `tsc` → `dist/`; `exports` — `types: ./src/index.ts`, `default: ./dist/index.js`;
  бібліотека компілюється з `types: []` — `node:*` у ній навіть не типізується.
- Застосунок (`src/modules/balances`): реалізація для PostgreSQL і пам'яті, HTTP-маршрут і
  composition — `membership: groups`, `currentUser: () => currentUserId()`.
- Межу перевіряє `npm run boundaries` (CI `quality`): `library-isolation` (бібліотека імпортує лише
  власні файли), `library-public-api` (лише корінь пакета), `external-scope` (імпорт бібліотеки
  лише з `src/modules/balances/`), `no-raw-js` (у `src/` і `packages/*/src` лише `.ts`).
- Тести бібліотеки — лише з фейками через DI (`packages/balances/test`).

## Consequences

- Сам винос не змінює продуктивність: повільна частина — SQL-view `group_balances` (adr/0012,
  `docs/task5/baseline.md`). Оптимізація й повторний бейзлайн — наступним кроком (рішення 3а).
- `net` у контракті — `number` (цілі мінорні одиниці): брендований `SignedMoney` застосунку
  лишається за межею; цілісність перевіряє `suggestTransfers` (`RangeError`).
- Docker-образ копіює `packages/balances/{package.json,dist}`; `node_modules/@dilymo/balances` —
  симлінк workspace (перевірено симуляцією шарів; реальну збірку перевірить CI `image`).
- Невикористані індекси зафіксовано в аудиті, не видаляються (рішення 4).
