-- Рев'ю студента (Завдання 3): перевірка Σ часток = сума спрацьовувала лише на зміни
-- expense_splits, тож витрату без жодної частки можна було закомітити — баланс групи
-- отримував «гроші нізвідки». Відкладений AFTER INSERT на expenses перевіряє ту саму
-- рівність на COMMIT: витрата й частки, вставлені в одній транзакції, проходять.
-- Транзакцією керує раннер міграцій (scripts/db/migrate.ts).

CREATE CONSTRAINT TRIGGER check_expense_splits_on_insert
    AFTER INSERT ON expenses
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION trg_check_expense_amount_update();
