-- Допоміжний частковий індекс для backfill db/data/002: кожен батч бере незаповнені рядки з
-- індексу, а не переглядає таблицю з початку (інакше на 3 млн рядків — квадратична робота).
-- Після backfill індекс порожній; прибрати — наступним релізом (contract).
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_splits_group_id_missing ON expense_splits (expense_id, user_id) WHERE group_id IS NULL;
