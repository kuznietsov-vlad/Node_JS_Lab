-- Генератор навантажувальних даних Dilymo (Завдання 5). Тригери й FK увімкнені — дані проходять
-- ту саму валідацію, що й через API. Детермінований (setseed). Параметр: кількість витрат.
--   psql -v expenses=100000 -f scripts/perf/gen.sql
-- 30% витрат — у «гарячій» групі «Group 1» (50 учасників), решта рівномірно по 499 групах (4–8).
-- Перекази — 10% від кількості витрат. ANALYZE навмисно НЕ викликається (рішення: бейзлайн «як є»).
\set ON_ERROR_STOP on
\if :{?expenses}
\else
  \set expenses 100000
\endif
\timing on
SELECT setseed(0.42);

-- 5 000 користувачів
INSERT INTO users (email, name)
SELECT 'u' || i || '@perf.test', 'User ' || i FROM generate_series(1, 5000) i;

-- 500 груп: №1 «гаряча» (50 учасників), решта по 4–8
CREATE TEMP TABLE u AS SELECT id, row_number() OVER (ORDER BY email) AS n FROM users;
CREATE TEMP TABLE g AS
SELECT gen_random_uuid() AS id, i AS n, CASE WHEN i = 1 THEN 50 ELSE 4 + (random() * 4)::int END AS size
FROM generate_series(1, 500) i;
INSERT INTO groups (id, name, created_by)
SELECT g.id, 'Group ' || g.n, (SELECT id FROM u WHERE u.n = 1 + ((g.n * 7) % 5000)) FROM g;
INSERT INTO group_members (group_id, user_id)
SELECT g.id, u.id FROM g JOIN LATERAL generate_series(0, g.size - 1) k ON true
JOIN u ON u.n = 1 + ((g.n * 97 + k) % 5000);

CREATE TEMP TABLE gm AS
SELECT g.id AS group_id, g.n, array_agg(m.user_id ORDER BY m.user_id) AS members
FROM g JOIN group_members m ON m.group_id = g.id GROUP BY g.id, g.n;

-- :expenses витрат: 30% у гарячій групі, решта рівномірно; частки порівну на 2–4 учасників
BEGIN;
CREATE TEMP TABLE plan ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, gm.group_id, gm.members,
       1 + floor(random() * cardinality(gm.members))::int AS payer_i,
       2 + floor(random() * 3)::int AS parts,
       (100 + floor(random() * 50000))::bigint AS per_part,
       now() - (random() * interval '365 days') AS created_at
FROM generate_series(1, :expenses) i
JOIN gm ON gm.n = CASE WHEN i <= :expenses * 3 / 10 THEN 1 ELSE 2 + (i % 499) END;

INSERT INTO expenses (id, group_id, paid_by, title, amount, created_at, created_by)
SELECT id, group_id, members[payer_i], 'Витрата', per_part * least(parts, cardinality(members)),
       created_at, members[payer_i]
FROM plan;

INSERT INTO expense_splits (expense_id, user_id, amount)
SELECT p.id, p.members[1 + ((p.payer_i - 1 + k) % cardinality(p.members))], p.per_part
FROM plan p JOIN LATERAL generate_series(0, least(p.parts, cardinality(p.members)) - 1) k ON true;
COMMIT;

-- перекази: 10% від кількості витрат
INSERT INTO settlements (group_id, from_user_id, to_user_id, amount, created_at)
SELECT gm.group_id, gm.members[1], gm.members[2], (100 + floor(random() * 10000))::bigint,
       now() - (random() * interval '365 days')
FROM generate_series(1, :expenses / 10) i JOIN gm ON gm.n = 1 + (i % 500);
