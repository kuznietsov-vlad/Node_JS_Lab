-- Рішення студента Q1, Q4 (spec.md): м'який вихід із групи, лише активні учасники, ідемпотентність.
BEGIN;

-- Q1: вихід = left_at = now(); повернення = left_at = NULL. Історія й FK лишаються цілими.
ALTER TABLE group_members ADD COLUMN left_at TIMESTAMPTZ NULL;

CREATE INDEX idx_group_members_active
    ON group_members (group_id, user_id)
    WHERE left_at IS NULL;

-- Q1: у нових частках можуть брати участь лише активні учасники.
CREATE OR REPLACE FUNCTION trg_check_expense_split_member()
RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM expenses e
        JOIN group_members gm
          ON gm.group_id = e.group_id
         AND gm.user_id = NEW.user_id
         AND gm.left_at IS NULL
        WHERE e.id = NEW.expense_id
    ) THEN
        RAISE EXCEPTION 'User % is not an active member of the group for expense %', NEW.user_id, NEW.expense_id
            USING ERRCODE = '23503';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Q1: складений FK перевіряє лише існування рядка членства, тож активність
-- платника й учасників переказу перевіряється тригером.
CREATE OR REPLACE FUNCTION trg_check_active_members()
RETURNS TRIGGER AS $$
DECLARE
    v_users UUID[];
    v_user UUID;
BEGIN
    -- окремі гілки IF: PL/pgSQL розбирає кожен вираз CASE, а поля таблиць різні
    IF TG_TABLE_NAME = 'expenses' THEN
        v_users := ARRAY[NEW.paid_by];
    ELSE
        v_users := ARRAY[NEW.from_user_id, NEW.to_user_id];
    END IF;
    FOREACH v_user IN ARRAY v_users LOOP
        IF NOT EXISTS (
            SELECT 1 FROM group_members
            WHERE group_id = NEW.group_id AND user_id = v_user AND left_at IS NULL
        ) THEN
            RAISE EXCEPTION 'User % is not an active member of group %', v_user, NEW.group_id
                USING ERRCODE = '23503';
        END IF;
    END LOOP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_expense_payer_active
    BEFORE INSERT ON expenses
    FOR EACH ROW EXECUTE FUNCTION trg_check_active_members();

CREATE TRIGGER check_settlement_members_active
    BEFORE INSERT ON settlements
    FOR EACH ROW EXECUTE FUNCTION trg_check_active_members();

-- Q1: баланси лише активних учасників (у тих, хто вийшов, net = 0 за правилом виходу).
CREATE OR REPLACE VIEW group_balances AS
WITH ledger AS (
    SELECT group_id, paid_by AS user_id, amount AS delta
    FROM expenses
    UNION ALL
    SELECT e.group_id, es.user_id, -es.amount AS delta
    FROM expense_splits es
    JOIN expenses e ON e.id = es.expense_id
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

-- Q4: ідемпотентність POST. Ключ і відповідь пишуться в тій самій транзакції, що й дані.
CREATE TABLE idempotency_keys (
    scope VARCHAR(200) NOT NULL,
    idempotency_key VARCHAR(200) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    status_code SMALLINT NOT NULL,
    response_body JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, idempotency_key),
    CONSTRAINT idempotency_key_not_blank CHECK (btrim(idempotency_key) <> '')
);

CREATE INDEX idx_idempotency_keys_created ON idempotency_keys (created_at);

COMMIT;
