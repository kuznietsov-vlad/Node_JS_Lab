-- Тестові дані для стейджу (рішення студента): не міграція — запускається вручну або один раз
-- при першому розгортанні: `docker compose run --rm app_blue seed`. Ідемпотентно: фіксовані id +
-- ON CONFLICT, повторний запуск нічого не дублює. Довідники (валюти, типи поділу) — у міграціях.

INSERT INTO users (id, email, name) VALUES
    ('5eed0000-0000-4000-8000-000000000001', 'olia@demo.dilymo', 'Оля'),
    ('5eed0000-0000-4000-8000-000000000002', 'petro@demo.dilymo', 'Петро'),
    ('5eed0000-0000-4000-8000-000000000003', 'ira@demo.dilymo', 'Іра')
ON CONFLICT DO NOTHING;

INSERT INTO groups (id, name, currency_code, created_by) VALUES
    ('5eed0000-0000-4000-8000-0000000000a1', 'Карпати (демо)', 'UAH', '5eed0000-0000-4000-8000-000000000001')
ON CONFLICT DO NOTHING;

INSERT INTO group_members (group_id, user_id) VALUES
    ('5eed0000-0000-4000-8000-0000000000a1', '5eed0000-0000-4000-8000-000000000001'),
    ('5eed0000-0000-4000-8000-0000000000a1', '5eed0000-0000-4000-8000-000000000002'),
    ('5eed0000-0000-4000-8000-0000000000a1', '5eed0000-0000-4000-8000-000000000003')
ON CONFLICT DO NOTHING;

-- Витрата й частки — у транзакції seed: відкладений тригер звірить Σ часток на COMMIT.
INSERT INTO expenses (id, group_id, paid_by, title, amount, split_type, created_by) VALUES
    ('5eed0000-0000-4000-8000-0000000000e1', '5eed0000-0000-4000-8000-0000000000a1',
     '5eed0000-0000-4000-8000-000000000001', 'Житло', 300000, 'equal', '5eed0000-0000-4000-8000-000000000001')
ON CONFLICT DO NOTHING;

INSERT INTO expense_splits (expense_id, user_id, amount) VALUES
    ('5eed0000-0000-4000-8000-0000000000e1', '5eed0000-0000-4000-8000-000000000001', 100000),
    ('5eed0000-0000-4000-8000-0000000000e1', '5eed0000-0000-4000-8000-000000000002', 100000),
    ('5eed0000-0000-4000-8000-0000000000e1', '5eed0000-0000-4000-8000-000000000003', 100000)
ON CONFLICT DO NOTHING;
