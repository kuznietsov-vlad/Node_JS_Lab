-- Завдання 4: приклад зміни без простою (expand). Обидві інструкції миттєві й не сканують
-- таблицю: nullable-колонка — лише метадані; FK NOT VALID не перевіряє наявні рядки.
-- Стара версія коду, що ще обслуговує трафік під час blue-green, колонку просто не бачить.
-- Заповнення — db/data/001_backfill_expenses_created_by.sql, індекс — db/indexes/001_….
-- VALIDATE CONSTRAINT і NOT NULL — наступним релізом (contract), коли backfill пройде всюди.

ALTER TABLE expenses ADD COLUMN created_by UUID NULL;

ALTER TABLE expenses
    ADD CONSTRAINT expenses_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT NOT VALID;
