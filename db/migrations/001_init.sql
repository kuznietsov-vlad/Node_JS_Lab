BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE currencies (
    code CHAR(3) PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    minor_units SMALLINT NOT NULL DEFAULT 2,
    CONSTRAINT currencies_code_upper CHECK (code ~ '^[A-Z]{3}$'),
    CONSTRAINT currencies_minor_units_valid CHECK (minor_units BETWEEN 0 AND 4)
);

CREATE TABLE split_types (
    code VARCHAR(20) PRIMARY KEY,
    description VARCHAR(120) NOT NULL
);

INSERT INTO currencies (code, name, minor_units) VALUES
    ('UAH', 'Українська гривня', 2),
    ('USD', 'Долар США', 2),
    ('EUR', 'Євро', 2);

INSERT INTO split_types (code, description) VALUES
    ('equal', 'Порівну між обраними учасниками'),
    ('exact', 'Фіксовані суми в мінімальних одиницях'),
    ('percent', 'У відсотках від загальної суми'),
    ('shares', 'Пропорційно часткам (коефіцієнтам)');

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
    CONSTRAINT users_name_not_blank CHECK (btrim(name) <> '')
);

CREATE TABLE groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL,
    currency_code CHAR(3) NOT NULL DEFAULT 'UAH' REFERENCES currencies(code) ON DELETE RESTRICT,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT groups_name_not_blank CHECK (btrim(name) <> '')
);

CREATE TABLE group_members (
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, user_id)
);

CREATE TABLE expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    paid_by UUID NOT NULL,
    title VARCHAR(255) NOT NULL,
    amount BIGINT NOT NULL,
    split_type VARCHAR(20) NOT NULL DEFAULT 'equal' REFERENCES split_types(code) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT expenses_title_not_blank CHECK (btrim(title) <> ''),
    CONSTRAINT expenses_amount_positive CHECK (amount > 0),
    CONSTRAINT expenses_payer_in_group FOREIGN KEY (group_id, paid_by)
        REFERENCES group_members (group_id, user_id) ON DELETE RESTRICT
);

CREATE TABLE expense_splits (
    expense_id UUID NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    amount BIGINT NOT NULL,
    PRIMARY KEY (expense_id, user_id),
    CONSTRAINT expense_splits_amount_non_negative CHECK (amount >= 0)
);

CREATE TABLE settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    from_user_id UUID NOT NULL,
    to_user_id UUID NOT NULL,
    amount BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT settlements_amount_positive CHECK (amount > 0),
    CONSTRAINT settlements_different_users CHECK (from_user_id <> to_user_id),
    CONSTRAINT settlements_from_member FOREIGN KEY (group_id, from_user_id)
        REFERENCES group_members (group_id, user_id) ON DELETE RESTRICT,
    CONSTRAINT settlements_to_member FOREIGN KEY (group_id, to_user_id)
        REFERENCES group_members (group_id, user_id) ON DELETE RESTRICT
);

CREATE OR REPLACE FUNCTION trg_check_expense_split_member()
RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM expenses e
        JOIN group_members gm
          ON gm.group_id = e.group_id
         AND gm.user_id = NEW.user_id
        WHERE e.id = NEW.expense_id
    ) THEN
        RAISE EXCEPTION 'User % is not a member of the group for expense %', NEW.user_id, NEW.expense_id
            USING ERRCODE = '23503';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_expense_split_member
    BEFORE INSERT OR UPDATE OF expense_id, user_id ON expense_splits
    FOR EACH ROW
    EXECUTE FUNCTION trg_check_expense_split_member();

CREATE OR REPLACE FUNCTION trg_check_expense_splits_sum()
RETURNS TRIGGER AS $$
DECLARE
    v_expense_id UUID;
    v_expected BIGINT;
    v_actual BIGINT;
BEGIN
    v_expense_id := COALESCE(NEW.expense_id, OLD.expense_id);

    SELECT amount INTO v_expected
    FROM expenses
    WHERE id = v_expense_id;

    IF v_expected IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(SUM(amount), 0) INTO v_actual
    FROM expense_splits
    WHERE expense_id = v_expense_id;

    IF v_actual <> v_expected THEN
        RAISE EXCEPTION 'Expense % total (%) does not match sum of splits (%)', v_expense_id, v_expected, v_actual
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_check_expense_amount_update()
RETURNS TRIGGER AS $$
DECLARE
    v_actual BIGINT;
BEGIN
    SELECT COALESCE(SUM(amount), 0) INTO v_actual
    FROM expense_splits
    WHERE expense_id = NEW.id;

    IF v_actual <> NEW.amount THEN
        RAISE EXCEPTION 'Expense % total (%) does not match sum of splits (%)', NEW.id, NEW.amount, v_actual
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER check_expense_splits_sum
    AFTER INSERT OR UPDATE OR DELETE ON expense_splits
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION trg_check_expense_splits_sum();

CREATE CONSTRAINT TRIGGER check_expense_amount_update
    AFTER UPDATE OF amount ON expenses
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION trg_check_expense_amount_update();

CREATE INDEX idx_users_name_trgm ON users USING gin (name gin_trgm_ops);

CREATE INDEX idx_groups_created_by ON groups (created_by);
CREATE INDEX idx_groups_currency_code ON groups (currency_code);
CREATE INDEX idx_group_members_user_joined ON group_members (user_id, joined_at DESC) INCLUDE (group_id);

CREATE INDEX idx_expenses_group_created ON expenses (group_id, created_at DESC, id DESC);
CREATE INDEX idx_expenses_paid_by_created ON expenses (paid_by, created_at DESC);
CREATE INDEX idx_expenses_split_type ON expenses (split_type);
CREATE INDEX idx_expenses_title_trgm ON expenses USING gin (title gin_trgm_ops);

CREATE INDEX idx_expenses_group_payer_amount ON expenses (group_id, paid_by) INCLUDE (amount);
CREATE INDEX idx_settlements_group_from_amount ON settlements (group_id, from_user_id) INCLUDE (amount);
CREATE INDEX idx_settlements_group_to_amount ON settlements (group_id, to_user_id) INCLUDE (amount);

CREATE INDEX idx_expense_splits_user_nonzero
    ON expense_splits (user_id, expense_id)
    INCLUDE (amount)
    WHERE amount > 0;

CREATE INDEX idx_settlements_group_created ON settlements (group_id, created_at DESC, id DESC);
CREATE INDEX idx_settlements_from_user_created ON settlements (from_user_id, created_at DESC);
CREATE INDEX idx_settlements_to_user_created ON settlements (to_user_id, created_at DESC);

CREATE VIEW group_balances AS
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
GROUP BY gm.group_id, gm.user_id;

COMMIT;