# Перелік перевірок

| #   | Перевірка                                              | Інструмент                    | Команда                | Коли                    |
| --- | ------------------------------------------------------ | ----------------------------- | ---------------------- | ----------------------- |
| 1   | Формат (TS, JSON, Markdown)                            | Biome                         | `npm run format:check` | pre-commit              |
| 2   | Лінтер (recommended + суворі правила)                  | Biome                         | `npm run lint`         | pre-commit              |
| 3   | Типи (`strict`, `noUncheckedIndexedAccess`)            | `tsc --noEmit`                | `npm run typecheck`    | pre-commit              |
| 4   | Межі модулів, цикли, npm-імпорти в `src`               | `scripts/check-boundaries.ts` | `npm run boundaries`   | pre-commit              |
| 5   | Повідомлення коміту — Conventional Commits             | `.githooks/commit-msg`        | —                      | commit-msg              |
| 6   | Smoke-тест: сервер піднімається, `/health`, `/version` | `node:test`                   | `npm test`             | pre-push                |
| 7   | Тести перевіряльника меж і контрактів                  | `node:test`                   | `npm test`             | pre-push                |
| 8   | Збірка в `dist/`                                       | `tsc -p tsconfig.build.json`  | `npm run build`        | pre-push                |
| 9   | Відомі вразливості залежностей                         | `npm audit`                   | `npm audit`            | вручну; CI — Завдання 4 |

Усе разом: `npm run check`. Хуки вмикаються один раз: `npm run hooks:install`.

## Чому розподіл саме такий

- **pre-commit — до ~5 с.** Перевірки 1–4 не запускають код, тож швидкі. Повільний
  pre-commit провокує `--no-verify`.
- **pre-push — те, що запускає код.** Тести й збірка повільніші, але без них у віддалений
  репозиторій не потрапить зламаний застосунок.
- **Межі модулів у pre-commit, а не на рев'ю.** Перший варіант AI порушив межі двічі
  (`ai/review-01-modules.md`). Людина на рев'ю пропустила б це з більшою ймовірністю, ніж скрипт.
- **CI (Завдання 4)** запускатиме `npm run check` ще раз: хуки локальні й їх можна не встановити.

## Правила лінтера понад recommended

| Правило                                 | Чому                                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| `noExplicitAny`                         | `any` вимикає перевірку типів саме там, де AI найчастіше помиляється                   |
| `noNonNullAssertion`                    | `x!` ховає `undefined`; разом з `noUncheckedIndexedAccess` змушує обробити відсутність |
| `useImportType`                         | type-only імпорти стираються; вимога нативного стирання типів Node (adr/0001)          |
| `noConsole` (крім `scripts/`)           | логування піде через окремий логер (Завдання 5), не через `console`                    |
| `noUnusedImports` / `noUnusedVariables` | мертвий код від генерацій не накопичується                                             |
