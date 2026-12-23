# Эксплуатация

Здесь собраны команды оператора. Порядок работы в кабинете и контрольные точки запуска приведены в [руководстве](guide.md).

## Сервер

- **Где.** По требованиям проекта база и бэкапы размещаются в России. Согласуйте место хранения и обработку данных с ответственным за персональные данные клиники. Новых регулярных платежей не добавляем: используется уже оплаченный сервер клиники или постоянно включённый мини-ПК со статическим IP.
- **Что нужно.** Ubuntu 24.04 или Debian 12+, 1–2 vCPU, 1–2 ГБ памяти, от 10 ГБ локального SSD (SQLite WAL не работает на сетевых дисках). Node.js `^24.15.0` в `/usr/bin/node`, pnpm из `packageManager`, `git`, `caddy`, `age`, `openssl`, `tar`, `curl`, `fontconfig` и `fonts-dejavu-core`. Утилита `sqlite3` пригодится для ручной диагностики. Проверьте `fc-match 'DejaVu Sans'` и откройте `/api/public/campaigns/<slug>/og.jpg` у акции с автоматически созданной обложкой. Убедитесь, что вместо русских букв нет квадратов.
- **Хосты.** `wheel.reme-clinic.ru` — гости, `admin-wheel.reme-clinic.ru` — кабинет. Сайт `reme-clinic.ru` остаётся на Tilda.

| Путь                                                          | Что                                                         |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| `/opt/reme-wheel/releases/<время>`                            | релизы; `/opt/reme-wheel/current` — симлинк на действующий  |
| `/var/lib/reme-wheel/wheel.db`, `/var/lib/reme-wheel/uploads` | база и картинки (единственное, что пишет сервис)            |
| `/var/backups/reme-wheel`                                     | зашифрованные бэкапы; `pre-deploy/` — снимки перед релизами |
| `/etc/reme-wheel/reme-wheel.env`                              | переменные окружения и секреты (`root:remewheel`, `640`)    |
| `/srv/maintenance`                                            | страница техперерыва для Caddy                              |

## Первая установка

Для первой установки задайте в `DATABASE_PATH` путь к новому файлу SQLite. Начальная схема не переносит данные из предрелизных баз. Их файлы и архивы храните отдельно. При несовпадении истории миграций проверьте путь и версию релиза. Не правьте журнал Drizzle вручную.

1. Создайте пользователя и каталоги **только на чистом сервере**. При обновлении переходите сразу к [релизу](#релиз-и-откат).

   ```sh
   sudo useradd --system --home-dir /var/lib/reme-wheel --create-home --shell /usr/sbin/nologin remewheel
   sudo mkdir -p /opt/reme-wheel/releases /var/lib/reme-wheel/uploads /var/backups/reme-wheel /etc/reme-wheel /srv/maintenance
   sudo chown -R remewheel:remewheel /var/lib/reme-wheel /var/backups/reme-wheel
   sudo chmod 750 /var/lib/reme-wheel /var/backups/reme-wheel
   sudo chown root:remewheel /etc/reme-wheel
   sudo chmod 750 /etc/reme-wheel
   sudo touch /etc/reme-wheel/reme-wheel.env
   sudo chown root:remewheel /etc/reme-wheel/reme-wheel.env
   sudo chmod 640 /etc/reme-wheel/reme-wheel.env
   ```

2. DNS: две `A`-записи на IP сервера, записи `@` и `www` (Tilda) не трогать.

   ```text
   wheel.reme-clinic.ru.        300  IN  A  <IP>
   admin-wheel.reme-clinic.ru.  300  IN  A  <IP>
   ```

3. Файл `/etc/reme-wheel/reme-wheel.env`. Секреты: `openssl rand -base64 48`. На отдельной доверенной машине создайте ключ бэкапа командой `age-keygen -o reme-wheel-recovery-key.txt`; публичная часть идёт в `AGE_PUBLIC_KEY`, приватный файл хранится офлайн у владельца, не на сервере.

   ```ini
   NODE_ENV=production
   PUBLIC_APP_ORIGIN=https://wheel.reme-clinic.ru
   ADMIN_APP_ORIGIN=https://admin-wheel.reme-clinic.ru
   APP_ORIGIN=https://wheel.reme-clinic.ru
   NUXT_PUBLIC_APP_ORIGIN=https://wheel.reme-clinic.ru
   NUXT_PUBLIC_ADMIN_ORIGIN=https://admin-wheel.reme-clinic.ru
   NUXT_PUBLIC_CLINIC_PHONE="+7 900 000 00 00"
   NUXT_PUBLIC_SQNS_BOOKING_URL=https://sqns.ru/
   BETTER_AUTH_URL=https://admin-wheel.reme-clinic.ru
   BETTER_AUTH_SECRET=<случайная строка от 32 символов>
   TILDA_ALLOWED_ORIGINS="https://reme-clinic.ru https://www.reme-clinic.ru"
   DATABASE_PATH=/var/lib/reme-wheel/wheel.db
   UPLOADS_DIR=/var/lib/reme-wheel/uploads
   SPIN_RATE_LIMIT_PER_HOUR_PER_IP=45
   SPIN_RATE_LIMIT_PER_30S_PER_IP=5
   ALTCHA_ENABLED=false
   ALTCHA_HMAC_KEY=
   TELEGRAM_BOT_TOKEN=
   TELEGRAM_API_BASE_URL=https://api.telegram.org
   AGE_PUBLIC_KEY=age1...
   BACKUP_DIR=/var/backups/reme-wheel
   BACKUP_RETENTION_DAYS=14
   LOG_LEVEL=info
   ```

   Розыгрыши ограничены по адресу подключения: 5 за полминуты и 45 за час. В одной сети Wi-Fi адрес общий, поэтому на дне открытых дверей гости быстро упрутся в отказ. На время такого события поднимите `SPIN_RATE_LIMIT_PER_HOUR_PER_IP` и `SPIN_RATE_LIMIT_PER_30S_PER_IP` с запасом на число гостей, перезапустите сервис, затем верните прежние значения.

   Отредактируйте файл через `sudoedit /etc/reme-wheel/reme-wheel.env`. Замените шаблоны секрета и ключа, учебный телефон и ссылку SQNS на реквизиты клиники. При включении ALTCHA задайте отдельный `ALTCHA_HMAC_KEY` от 32 случайных символов. Для ботов добавьте переменные из [шаблона](../.env.example). Не переносите `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`, `SEED_*` и флаги тестов. Не добавляйте комментарии после значений.

   В файле укажите `NODE_ENV=production`. Команда запуска systemd закрепляет production и адрес `127.0.0.1:3000`. Скрипт релиза проверяет режим до остановки сервиса. При обновлении существующей установки перенесите изменённые юниты из `infra/systemd/` и выполните `sudo systemctl daemon-reload`.

   Только строки `KEY=VALUE` (значение можно взять в кавычки), без команд и подстановок: файл читают systemd и `deploy-release.sh`, но не исполняют как скрипт. Проверка production требует разные HTTPS-хосты, совпадающие пары origin основного приложения и Nuxt и заполненные публичные контакты. Для техперерыва Caddy использует статическую копию этих контактов. После изменения заново сгенерируйте её и перезапустите приложение. На существующей установке отдельно проверьте основную ссылку в кабинете и ссылки опубликованных акций.

4. Релиз, миграции, первый администратор. Для сборки нужен полный checkout с `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `nuxt.config.ts`, `app/`, `public/` и зависимостями разработки. Собранный релиз должен содержать `.output/`, `drizzle/`, `server/`, `shared/`, `scripts/`, `infra/`, `package.json` и установленные зависимости. Сборка нативного модуля `better-sqlite3` при установке отключена (`pnpm-workspace.yaml`): пакет содержит готовые бинарники для linux-x64 и linux-arm64. На целевом сервере это ещё не проверялось — после `pnpm install` убедитесь, что `pnpm db:migrate` открывает базу.

   ```sh
   # Под обычной учётной записью сборки, с доступом на чтение к репозиторию.
   RELEASE="/opt/reme-wheel/releases/$(date -u +%Y%m%dT%H%M%SZ)"
   sudo install -d -m 755 -o "$(id -un)" -g "$(id -gn)" "$RELEASE"
   git clone "<URL репозитория>" "$RELEASE"
   cd "$RELEASE"
   git switch --detach "<проверенный commit>"
   node -v
   pnpm -v
   pnpm install --frozen-lockfile --prod=false
   pnpm build
   # Проверка env и генерация статической страницы без вывода секретов.
   sudo -u remewheel node --env-file=/etc/reme-wheel/reme-wheel.env scripts/render-maintenance.mjs > maintenance.html
   sudo install -m 644 maintenance.html /srv/maintenance/index.html
   sudo -u remewheel node --env-file=/etc/reme-wheel/reme-wheel.env scripts/db-migrate.mjs
   sudo -u remewheel bash -c '
     read -rp "Почта первого администратора: " ADMIN_EMAIL
     read -rsp "Пароль первого администратора: " ADMIN_PASSWORD
     printf "\n"
     export ADMIN_PASSWORD ADMIN_EMAIL ADMIN_NAME="Администратор Re’Me"
     exec node --env-file=/etc/reme-wheel/reme-wheel.env scripts/provision-admin.mjs
   '
   ```

   Проверяйте код выхода каждого шага и остановитесь при первой ошибке. Ввод пароля скрытый, длина 12–128 символов. `pnpm db:seed` и `pnpm db:demo` на сервере не запускайте. Оба требуют отдельные тестовые пароли, запрещают production и штатный каталог `/var/lib/`. Остальных сотрудников администратор заводит в кабинете («Настройки → Сотрудники»).

5. Caddy, systemd, ночной бэкап:

   ```sh
   # Только для нового Caddy. На общем сервере добавьте два блока в действующую конфигурацию.
   sudo cp infra/caddy/Caddyfile /etc/caddy/Caddyfile
   sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
   sudo ln -sfn "$RELEASE" /opt/reme-wheel/current
   sudo cp infra/systemd/reme-wheel.service infra/systemd/reme-wheel-backup.service infra/systemd/reme-wheel-backup.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemd-analyze verify /etc/systemd/system/reme-wheel.service
   sudo systemctl enable --now reme-wheel.service reme-wheel-backup.timer
   curl -fsS --retry 10 --retry-connrefused http://127.0.0.1:3000/api/healthz
   sudo systemctl list-timers reme-wheel-backup.timer
   ```

   Caddy сам получает сертификаты HTTPS, закрывает кабинет и API входа на публичном хосте и показывает страницу техперерыва гостям при недоступности upstream. Caddy читает `WHEEL_*` из собственного окружения, файл сервиса Nuxt ему недоступен. При смене доменов согласуйте оба виртуальных хоста с env. Юнит запускает сервис от `remewheel` в песочнице systemd: писать можно только в `/var/lib/reme-wheel`. При ошибке проверьте `journalctl -u reme-wheel -n 100`, права на данные, доступность DNS и TLS. Песочницу нужно проверить на целевом сервере.

## Релиз и откат

```sh
# Соберите новый каталог RELEASE по шагу 4 до pnpm build включительно.
# Не применяйте миграции вручную при обновлении работающего сервиса.
cd "$RELEASE"
sudo -u remewheel node --env-file=/etc/reme-wheel/reme-wheel.env scripts/render-maintenance.mjs > maintenance.html
sudo install -m 644 maintenance.html /srv/maintenance/index.html
sudo ./infra/scripts/deploy-release.sh "$RELEASE"
```

Скрипт останавливает сервис, снимает зашифрованный снимок в `$BACKUP_DIR/pre-deploy`, применяет миграции, переключает `current`, запускает сервис и проверяет `/api/healthz` до 15 раз с таймаутом 2 секунды и паузой 1 секунду.

- Если снимок не удался, сервис запускается снова на прежней версии, ничего не изменено.
- Если миграция не удалась, сервис остаётся остановленным: схема может опережать прежний код. Восстановите снимок `pre-deploy` (ниже) и запустите сервис.
- Если проверка здоровья не прошла, скрипт печатает команду отката на прежний релиз и `journalctl` для диагностики.

**Откат кода без новых миграций** (в `drizzle/` нового релиза нет новых файлов):

```sh
sudo ./infra/scripts/deploy-release.sh --rollback "/opt/reme-wheel/releases/<прежнее-время>"
```

Без бэкапа и без миграций, база остаётся живой.

**Откат с новыми миграциями.** Миграции только вперёд, старый код может не работать с новой схемой. Закройте входящий трафик, остановите работу ресепшена и зафиксируйте выдачи после релиза для закрытой сверки. Остановите сервис (`sudo systemctl stop reme-wheel`), сохраните актуальную базу (`sudo systemctl start reme-wheel-backup.service`) и проверьте завершение бэкапа. На копии проверьте совместимость скриптов **прежнего** релиза с обеими схемами, включая перенос стираний, прав доступа, отмен и погашений. При несовместимости оставьте сервис выключенным. Иначе восстановите снимок `pre-deploy` из каталога проверенного релиза и выполните `deploy-release.sh --rollback <прежний>`. Откройте трафик только после сверки. Этот путь ещё не репетировался — отрепетируйте его на копии до первого релиза с новыми миграциями. Снимки `pre-deploy` удаляются через `BACKUP_RETENTION_DAYS` дней.

**Техперерыв для гостей** включается командой `sudo touch /srv/maintenance/ENABLED`, выключается командой `sudo rm /srv/maintenance/ENABLED`. Кабинет и прямой доступ к локальному порту этот файл не закрывает. До восстановления отдельно остановите работу сотрудников.

После успешного релиза проверьте `readlink -f /opt/reme-wheel/current` и свободное место через `df -h`. Сохраняйте действующий релиз, предыдущий проверенный релиз и версии, нужные для восстановления из хранимых архивов. Остальные каталоги релизов можно удалить после проверки путей и резервных копий. Автоматического удаления релизов нет.

## Бэкапы и восстановление

- Ночной бэкап: таймер в 00:15 UTC со случайной задержкой до 120 секунд запускает `infra/scripts/backup.sh`: снимок базы через `VACUUM INTO`, проверка целостности, архив с картинками, шифрование `age`, удаление архивов старше `BACKUP_RETENTION_DAYS`. Необязательный `BACKUP_HEARTBEAT_URL` получает запрос после успешного бэкапа.
- Запустите внеплановый бэкап командой `sudo systemctl start reme-wheel-backup.service`. Перед записью скрипт проверяет место для снимка и архива с запасом 64 МиБ. Перед релизом проверяется и раздел базы. Бэкап перед деплоем не отправляет сигнал `BACKUP_HEARTBEAT_URL`.
- `restore.sh` не читает env-файл сервиса. Если пути или пользователь отличаются от стандартных, передайте `DATABASE_PATH`, `UPLOADS_DIR`, `SERVICE_NAME`, `SERVICE_USER` и `SERVICE_GROUP` прямо команде. Перед началом сверьте их с юнитом.
- Для распаковки используется закрытый каталог в `/var/tmp`. Если места мало, передайте `TMPDIR` на диске, где помещаются архив и распакованные файлы. На разделе приложения нужно место для восстановленной базы и изображений рядом с текущими.
- Для проверки без подмены рабочих данных задайте `ARCHIVE` и укажите временно подключённый файл закрытого ключа.

  ```sh
  ARCHIVE="/var/backups/reme-wheel/reme-wheel-<время>.tar.gz.age"
  sudo AGE_IDENTITY_FILE=/secure/offline-key.txt ./infra/scripts/restore.sh --verify-only "$ARCHIVE"
  ```

- Для репетиции подготовьте согласованный актуальный снимок SQLite через `VACUUM INTO`. Проверьте перенос стираний и миграции на копии.

  ```sh
  sudo AGE_IDENTITY_FILE=/secure/offline-key.txt ERASURE_SOURCE_DB="/secure/current.db" \
    ./infra/scripts/restore.sh --drill "$ARCHIVE"
  ```

- Для полного восстановления заранее задайте в `ARCHIVE` путь к проверенному архиву. Сохраните последнюю базу для сверки. Запускайте приложение только после успеха всех команд.

  ```sh
  sudo systemctl stop reme-wheel &&
    sudo systemctl start reme-wheel-backup.service &&
    sudo AGE_IDENTITY_FILE=/secure/offline-key.txt ./infra/scripts/restore.sh "$ARCHIVE" &&
    sudo systemctl start reme-wheel
  ```

  Скрипт мигрирует восстановленную копию, повторяет стирания из текущей базы (`DATABASE_PATH` или `ERASURE_SOURCE_DB`), снимает брони, отзывает прежнее восстановление и сессии, очищает получателей гостевых ботов и отменяет отложенные и неудачные уведомления персоналу, проверяет SQLite и только потом подменяет файлы. Для сверки нужна последняя актуальная база. Храните её отдельно до завершения проверки. Если она утрачена, сервис должен оставаться выключенным до сверки удалений, доступов и обязательств перед гостями.

  Скрипт переносит статусы, продления и доказательства отмены конкретного погашения. При отсутствии заявки в архиве сохраняет служебную запись `RESTORE_RIGHT_RETAINED` без контактов и кода, приостанавливает активные акции и помечает их и ранее приостановленные акции в журнале (`RESTORE_PAUSED`). Если в архиве акция ещё была черновиком, а после снимка уже выдавала сертификаты, скрипт останавливается до ручной сверки. Это не восстанавливает сам сертификат, остатки и ограничения повтора. До возобновления сверить расхождения с актуальной базой: кнопка «Возобновить» у такой акции сначала просит подтвердить сверку, подтверждение пишется в журнал. Неподтверждённые сертификаты или отмена без доказательства останавливают восстановление. Отдельно проверяйте недоступные после отката изображения, настройки, отложенные звонки и доступ сотрудников.

  Архив на том же диске не защищает от потери сервера. Храните отдельную зашифрованную копию в разрешённом месте и проверяйте восстановление с неё вместе с актуальным источником стираний.

## Уведомления и гостевые боты

- **Сотрудникам.** Отключение уведомлений в кабинете отменяет неотправленные сообщения. При повторном включении старая очередь не уходит в чат. Бот задаётся `TELEGRAM_BOT_TOKEN`, чаты — в кабинете («Настройки»), там же кнопка тестового сообщения. Проверка доступа к API Telegram с сервера: `sudo ./infra/scripts/check-telegram.sh /etc/reme-wheel/reme-wheel.env` (скрипт берёт из файла только `TELEGRAM_BOT_TOKEN` и `TELEGRAM_API_BASE_URL`, не исполняет его и не показывает токен в аргументах процесса). Если Telegram недоступен, выдача работает, а заявки и сбои доставки видны в «Заявках».
- **Гостевые боты** (выдача подарка в Telegram или MAX, необязательно). Отдельный бот, не тот, что для сотрудников: при одинаковых токенах канал выключается. Переменные: `GIFT_TELEGRAM_NAME`, `GIFT_TELEGRAM_TOKEN`, `GIFT_TELEGRAM_SECRET`, `GIFT_MAX_NAME`, `GIFT_MAX_TOKEN`, `GIFT_MAX_SECRET`; секреты 32–64 символа (`A-Z a-z 0-9 _ -`), разные для двух ботов. До открытия акции с выдачей в чате проверьте подписки на события ботов. Для согласия по кнопке нужны [callback_query в Telegram](https://core.telegram.org/bots/api#callbackquery) и [message_callback в MAX](https://dev.max.ru/docs-api/objects/Update). Регистрация выполняется вручную.

  Команда ниже регистрирует один выбранный канал. Выполните её из каталога релиза с параметром `telegram` или `max` после согласования подключения. Она меняет подписку у провайдера. Секреты читаются из файла, в аргументы командной строки и вывод не попадают. Проверьте, что URL API доверенный, а в MAX нет действующей дублирующей подписки.

  ```sh
  sudo -u remewheel node --env-file=/etc/reme-wheel/reme-wheel.env \
    --import ./scripts/application-imports.mjs --input-type=module - telegram <<'NODE'
  import { getAppEnv } from './server/utils/env.ts'
  import { giftBot } from './server/utils/gift-bot-config.ts'
  const channel = process.argv[2]
  if (!['telegram', 'max'].includes(channel)) throw Error('Выберите telegram или max')
  const env = getAppEnv()
  const bot = giftBot(channel, env)
  if (!bot) throw Error('Проверьте имя, токен и секрет канала')
  const url = env.PUBLIC_APP_ORIGIN + '/hooks/gifts/' + channel
  const telegram = channel === 'telegram'
  const api = telegram
    ? env.TELEGRAM_API_BASE_URL.replace(/\/$/, '') + '/bot' + bot.token + '/setWebhook'
    : 'https://platform-api2.max.ru/subscriptions'
  const body = telegram
    ? { url, secret_token: bot.secret, allowed_updates: ['message', 'callback_query'] }
    : { url, secret: bot.secret, update_types: ['bot_started', 'message_created', 'message_callback'] }
  const headers = { 'Content-Type': 'application/json' }
  if (!telegram) headers.Authorization = bot.token
  const response = await fetch(api, {
    method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000)
  }).catch(() => null)
  const result = response?.ok ? await response.json().catch(() => null) : null
  if (!result || (telegram ? result.ok !== true : result.success !== true)) {
    throw Error('Проверьте подключение и подписку в кабинете провайдера')
  }
  console.log('Подписка зарегистрирована', channel)
  NODE
  ```

  Редактор не даст опубликовать акцию с выдачей в мессенджерах, пока не настроен хотя бы один бот; гостю показываются только подключённые. Если на работающей акции отключить оба бота, гость увидит паузу. Статус в кабинете останется прежним. Перед запуском пройдите путь на закрытой тестовой акции для каждого включённого канала. Откройте мессенджер со страницы подарка. Нажмите Start и проверьте ссылку на документ, затем подтвердите согласие в чате. При включённом запросе номера передайте свой контакт после подтверждения. Проверьте отказ, повторное открытие, получение кода и показ того же сертификата на странице. Предпросмотр в редакторе не вызывает ботов.

## Tilda

В кабинете: «Акции → Ссылка и Tilda».

1. **Прямая ссылка.** Кнопки на сайте ведут на `https://wheel.reme-clinic.ru/c/<slug>` или на `https://wheel.reme-clinic.ru/` (последняя опубликованная доступная акция). Можно один раз вставить в «Настройки сайта → HTML-код перед `</body>`» скрипт переноса меток, тогда `utm_*`, `yclid`, `rb_clickid`, `_ym_uid`, `gclid`, `fbclid` дойдут до акции.
2. **QR на стойке.** PNG для печати или SVG для макета, с меткой `utm_source=qr_clinic`.
3. **Блок на странице.** Блок «T123 HTML-код» с кодом «На странице». Встраивать можно только `/c/<slug>?embed=1` и только с адресов из `TILDA_ALLOWED_ORIGINS`; для предпросмотра на `tilda.ws` добавьте его адрес. Восстановление сертификата проверяйте на опубликованной странице домена клиники: в чужом предпросмотре браузер может блокировать cookie.

Метка входящей рекламы заменяет стандартный `utm_source=tilda_banner`. Явно заданный другой источник сохраняется. Изменения в кабинете не меняют уже опубликованный HTML в Tilda. Для обновления переноса меток нужно заново скопировать вставку и переопубликовать страницу после согласования. Мессенджеры кешируют обложку ссылки, обновление может прийти с задержкой.

Согласие на внешние счётчики ставит сайт клиники cookie `reme_analytics_consent=granted`, общей для домена `reme-clinic.ru`. Без него акция работает с собственной аналитикой.

## Логи и состояние

- `sudo journalctl -u reme-wheel -f` — логи Pino в JSON, без телефонов, имён, почты, cookie и токенов.
- `curl -fsS http://127.0.0.1:3000/api/healthz` — проверка работоспособности.
- В кабинете: «Заявки» показывают сбои доставки уведомлений, «Настройки → Журнал действий» — действия сотрудников.

## До запуска в клинике

- **UR-1. Ресепшн.** Кто проверяет код и как скидка отражается в SQNS; кто отменяет ошибочное погашение (сейчас только администратор). Проверить ссылку на запись после перехода из акции. Три самостоятельных прогона редактора с маркетологом.
- **UR-2. Документы и данные.** Утверждённые тексты и адреса документов для согласия на обработку данных и правил акции, сроки хранения, налоговый вопрос по подаркам дороже 4 000 ₽. Проверить форму без строки о противопоказаниях и без отдельной ссылки «Политика» (решение владельца, согласование с юристом клиники обязательно). Порядок отзыва прежних согласий при потере доступа к сертификату.
- **UR-3. Эксплуатация.** Проверьте доступ Node.js к API подключённых ботов, включая цепочку TLS для `platform-api2.max.ru`. Проверку сертификата оставьте включённой. Сервер в РФ, доступ к DNS, ответственный за бэкапы и офлайн-ключ `age`. Доставка Telegram с этого сервера. Замена прежних ссылок на `game-lead.ru` и popup-вставок на сайте. Пробное восстановление из бэкапа с повтором стираний.
- **UR-4. Бренд и устройства.** Шрифты проекта локальные (Geologica, Golos Text, IBM Plex Mono); фирменный Alethia Next — только при подтверждённой веб-лицензии. На реальных устройствах: Safari, WebView Telegram, VK и MAX, клавиатура, вставка номера, открытие документов, копирование, возврат после записи.

## Ограничения для сотрудников

- В режиме «MAX и Telegram» запасного пути «по телефону» на странице нет. Срок брони (5 минут) не назван; бот не отвечает на произвольный текст и не повторяет прежний код при повторном входе.
- Напоминаний звонком нет: страница их не предлагает, публикация не требует согласия на звонок, очереди звонков нет. API принимает только отзыв согласия, данного в ранних сборках; порядок отзыва через клинику после потери cookie не нужен, пока такие согласия не появятся в рабочей базе.
- Экран «номер уже участвовал» не помогает восстановить свой код (не раскрывать факт выдачи по номеру — осознанный компромисс, `INV-5.3`).
- Новая акция получает стартовый набор подарков. Копия наследует подарки и тексты оригинала. Проверьте условия и даты перед публикацией.
- Акция с будущим стартом в списке помечена как «Активна»; в тестовом розыгрыше нет экрана выбора мессенджера.
- Гостя из Telegram или MAX без номера ресепшн находит только по коду; ресепшн не может сам отменить своё погашение (вопрос UR-1).
- Сумма чека при погашении не записывается. Аналитика не рассчитывает выручку и окупаемость.
