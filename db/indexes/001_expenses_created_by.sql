-- Важкий індекс (фаза indexes): CONCURRENTLY не блокує записи й не може йти в транзакції,
-- тому виконується окремим кроком після перемикання трафіку, а не на старті контейнера.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_created_by ON expenses (created_by);
