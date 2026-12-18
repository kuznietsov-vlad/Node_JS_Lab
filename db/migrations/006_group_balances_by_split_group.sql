-- Завдання 5, реліз 2 з 2 (contract після 005): view балансів читає частки групи напряму за
-- expense_splits.group_id через покриваючий idx_expense_splits_group_user — без з'єднання з
-- expenses і без повного перегляду всіх часток.
--
-- Запобіжник: якщо backfill (db/data/002) ще не завершений, частки з group_id IS NULL випали б із
-- балансів — гроші «зникли» б мовчки. Тоді міграція падає, контейнер не стає healthy, трафік
-- лишається на старій версії (adr/0011). Тому 005 і 006 — різні релізи: спершу 005 + фази
-- indexes і data, потім 006. На новій базі (часток немає) міграції йдуть підряд.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM expense_splits WHERE group_id IS NULL) THEN
        RAISE EXCEPTION 'expense_splits.group_id backfill is not finished (db/data/002): deploy 005 and run "data" first';
    END IF;
END
$$;

CREATE OR REPLACE VIEW group_balances AS
WITH ledger AS (
    SELECT group_id, paid_by AS user_id, amount AS delta
    FROM expenses
    UNION ALL
    SELECT es.group_id, es.user_id, -es.amount AS delta
    FROM expense_splits es
    WHERE es.amount > 0
    UNION ALL
    SELECT group_id, from_user_id AS user_id, amount AS delta
    FROM settlements
    UNION ALL
    SELECT group_id, to_user_id AS user_id, -amount AS delta
    FROM settlements
)
SELECT
    gm.group_id,
    gm.user_id,
    COALESCE(SUM(l.delta), 0)::BIGINT AS net
FROM group_members gm
LEFT JOIN ledger l
    ON l.group_id = gm.group_id
   AND l.user_id = gm.user_id
WHERE gm.left_at IS NULL
GROUP BY gm.group_id, gm.user_id;
