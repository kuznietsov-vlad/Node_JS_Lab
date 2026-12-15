-- Оновлення даних (фаза data): один батч ≤ 1000 рядків; раннер повторює, доки не оновиться 0.
-- Ідемпотентно (лише created_by IS NULL) — безпечно перезапускати. SKIP LOCKED не чекає на
-- рядки, які зараз змінює живий трафік. Для старих витрат автор невідомий — беремо платника.
UPDATE expenses SET created_by = paid_by
WHERE id IN (
    SELECT id FROM expenses
    WHERE created_by IS NULL
    ORDER BY id
    LIMIT 1000
    FOR UPDATE SKIP LOCKED
);
