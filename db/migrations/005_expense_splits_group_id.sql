-- Завдання 5 (рішення студента): group_id у expense_splits + покриваючий індекс, щоб баланси групи
-- читались по індексу, а не повним переглядом усіх часток із з'єднанням з витратами
-- (docs/task5/baseline.md). Реліз 1 з 2 — expand (adr/0012):
--   • nullable-колонка — лише метадані, таблиця не сканується й не переписується;
--   • тригер заповнює group_id у кожній новій частці з її витрати: і нова, і стара версія коду
--     (blue/green одночасно) пишуть частки без group_id — значення завжди береться з expenses,
--     тож розійтися з витратою не може;
--   • наявні рядки — db/data/002 (батчами), індекси — db/indexes/002 і 003 (CONCURRENTLY);
--   • view group_balances ще НЕ чіпаємо — перейде на group_id у 006, коли backfill завершиться.

ALTER TABLE expense_splits ADD COLUMN group_id UUID NULL;

CREATE OR REPLACE FUNCTION trg_expense_splits_set_group_id()
RETURNS TRIGGER AS $$
BEGIN
    SELECT e.group_id INTO NEW.group_id FROM expenses e WHERE e.id = NEW.expense_id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER expense_splits_set_group_id
    BEFORE INSERT OR UPDATE OF expense_id ON expense_splits
    FOR EACH ROW EXECUTE FUNCTION trg_expense_splits_set_group_id();

-- Перевірка суми часток спрацьовувала на БУДЬ-ЯКИЙ UPDATE часток — backfill group_id викликав би
-- її для кожного з мільйонів рядків, хоча сума від group_id не залежить. Звужуємо до колонок, які
-- реально змінюють суму витрати. Семантика для amount/expense_id та сама.
DROP TRIGGER check_expense_splits_sum ON expense_splits;
CREATE CONSTRAINT TRIGGER check_expense_splits_sum
    AFTER INSERT OR UPDATE OF amount, expense_id OR DELETE ON expense_splits
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION trg_check_expense_splits_sum();
