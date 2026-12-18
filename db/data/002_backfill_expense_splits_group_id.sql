-- Фаза data: один батч ≤ 5000 часток; раннер повторює, доки не оновиться 0 рядків.
-- Ідемпотентно (лише group_id IS NULL), SKIP LOCKED не чекає на рядки живого трафіку.
-- Кандидатів дає частковий індекс idx_expense_splits_group_id_missing (db/indexes/002), тому
-- фаза indexes має пройти раніше — агент стейджу так і запускає: indexes → data.
UPDATE expense_splits es
SET group_id = e.group_id
FROM expenses e
WHERE e.id = es.expense_id
  AND (es.expense_id, es.user_id) IN (
    SELECT expense_id, user_id FROM expense_splits
    WHERE group_id IS NULL
    LIMIT 5000
    FOR UPDATE SKIP LOCKED
  );
