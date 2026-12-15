# Розгортання стейджу (і проду — тим самим механізмом)

```text
PR → CI (перевірки) → merge у main → CI збирає образ з GIT_SHA → ghcr.io/…:main
                                                                    ▲ опитування раз на 45 с
                       VPS: systemd-таймер → deploy/agent.sh ───────┘
                              blue/green + Caddy (HTTPS через sslip.io) + PostgreSQL
```

GitHub Actions не знає ні IP сервера, ні паролів БД і не ходить по SSH: сервер сам тягне образ.

## Один раз на сервері (Ubuntu 24.04, Docker з compose plugin)

```sh
sudo mkdir -p /opt/dilymo && sudo chown "$USER" /opt/dilymo
git clone https://github.com/kuznietsov-vlad/Node_JS_Lab /opt/dilymo/repo
cp -r /opt/dilymo/repo/deploy /opt/dilymo/deploy
cp /opt/dilymo/deploy/stage.env.example /opt/dilymo/deploy/app.env   # заповнити IP і пароль

# Образ у GHCR після першої збірки приватний: зробіть пакет публічним (Package settings →
# Change visibility) або на сервері: docker login ghcr.io з токеном read:packages.

sudo cp /opt/dilymo/deploy/systemd/dilymo-agent.* /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now dilymo-agent.timer
journalctl -u dilymo-agent -f        # перше розгортання — за ~45 с
```

Відкрити лише 80/443 (`ufw allow 80,443/tcp`); 5432 назовні не публікується.

## Команди образу (однакові для стейджу й проду)

| Команда                    | Коли                     | Що робить                                               |
| -------------------------- | ------------------------ | ------------------------------------------------------- |
| `start` (за замовчуванням) | старт кольору            | міграції структури (lock, `lock_timeout 5s`) → сервер   |
| `indexes`                  | агент, після перемикання | `CREATE INDEX CONCURRENTLY` поза транзакцією            |
| `data`                     | агент, після перемикання | оновлення даних батчами                                 |
| `seed`                     | вручну, один раз         | тестові дані: `docker compose … run --rm app_blue seed` |
| `migrate`                  | вручну                   | лише міграції структури                                 |

## Перевірка

```sh
curl -s https://<ip-через-дефіси>.sslip.io/version   # SHA останнього коміту в main
curl -s https://<ip-через-дефіси>.sslip.io/ready     # {"status":"ready",…}
cat /opt/dilymo/deploy/state/active_color             # blue | green
```

## Правило для міграцій (зворотна сумісність)

Під час перемикання стара версія ще працює на вже змігрованій БД. Тому зміни схеми —
у два релізи (expand → contract): спершу додати (nullable-колонка, `NOT VALID`), заповнити
(`db/data`), почати використовувати; видаляти чи робити `NOT NULL` — наступним релізом.
Приклад — `expenses.created_by` (`004`, `db/data/001`, `db/indexes/001`).

## Якщо щось не так

| Симптом                                            | Причина і що робити                                                                                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker pull` → `denied` / `unauthorized`          | пакет GHCR приватний: зробити публічним або `docker login ghcr.io` з токеном `read:packages`                                                    |
| HTTPS не відкривається 1–2 хв після першого старту | Caddy отримує сертифікат: `docker compose … logs caddy`                                                                                         |
| Let's Encrypt відмовляє для `sslip.io` (ліміти)    | у `app.env` замінити `sslip.io` на `nip.io` і запустити `./agent.sh`                                                                            |
| агент пише `already failed health check`           | цей образ не став healthy; лог контейнера агент надрукував у попередньому запуску (`journalctl -u dilymo-agent`); виправити й злити новий коміт |
| `/ready` → 503 `migrations: pending`               | міграція структури впала (напр. `lock_timeout`): `docker compose … logs app_<колір>`                                                            |
