-- Покриваючий індекс для балансів (рішення студента): частки групи, згруповані за учасником,
-- з сумою в самому індексі — читання без звернень до таблиці (index-only scan).
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_splits_group_user ON expense_splits (group_id, user_id) INCLUDE (amount);
