// Rebuilds docs/guide.pdf, the illustrated guide for the clinic's staff, from the pictures in
// docs/showcase and the texts below. Everything is local: no server and no network.
//
//   node scripts/guide-pdf.mjs
//
// Pictures show synthetic guests only. Take them from a disposable database.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import sharp from 'sharp'

const require = createRequire(import.meta.url)
const DOCS = 'https://github.com/kkrukkk/wheel/blob/main/docs/'
const file = (path) => fileURLToPath(new URL('../docs/' + path, import.meta.url))

/** Each step is [title, text]; `pictures` are files of docs/showcase, phones stand side by side. */
const PAGES = [
  {
    title: 'Новая акция',
    pictures: ['new-campaign'],
    steps: [
      [
        'Откройте кабинет',
        'Войдите по служебному адресу. В разделе «Акции» сразу появится форма для первой акции. В следующий раз нажмите «Новая акция».',
      ],
      [
        'Выберите механику',
        'Колесо, конверт и скретч-карта разыгрывают подарок. Подбор находит его по ответам гостя. Приглашение вручает один известный подарок. Подарок всегда определяет сервер.',
      ],
      [
        'Создайте черновик',
        'Введите короткое название, выберите тему и нажмите «Создать черновик». Название может стать частью ссылки, поэтому личных данных в нём быть не должно.',
      ],
    ],
    note: 'До публикации черновик виден только команде. Для начала достаточно выбрать механику и тему.',
  },
  {
    title: 'Первый экран',
    pictures: ['editor-look'],
    steps: [
      [
        'Задайте порядок шагов',
        'В «Предложении» выберите способ получения. На телефоне можно начать с формы или игры. На компьютере при выдаче по телефону форма видна рядом с игрой.',
      ],
      [
        'Укажите два срока',
        'Дата окончания акции определяет последний день выдачи. У каждого сертификата есть свой срок действия. Проверьте обе даты по Москве.',
      ],
      [
        'Сравните два вида',
        'Во вкладке «Оформление» выберите фон и цвета. Посмотрите оба вида, «Десктоп» и «Смартфон». Проверьте, легко ли прочитать условия и найти кнопку.',
      ],
    ],
    note: 'Если гость забирает сертификат в Telegram или MAX, сначала настройте и проверьте гостевого бота. Без номера телефона используйте индивидуальные коды.',
  },
  {
    title: 'Подарки и шансы',
    pictures: ['editor-gifts'],
    steps: [
      [
        'Откройте строку подарка',
        'Задайте размер скидки или название подарка, доступные услуги и минимальный чек. Если у скидки есть предел, укажите его в настройках.',
      ],
      [
        'Настройте частоту',
        'Вес задаёт шанс среди доступных подарков. Если подарков два и их веса равны 3 и 1, шансы составят 75 % и 25 %. Цвет и положение сектора на шанс не влияют.',
      ],
      [
        'Сверьте остатки',
        'Оставьте от 2 до 12 активных подарков. Когда тираж закончится, этот подарок перестанет выпадать. При гарантированной выдаче нужен хотя бы один подарок без лимита.',
      ],
    ],
    note: 'Индивидуальный код относится к одному сертификату. Если код общий, сотрудник на стойке уточнит номер телефона гостя.',
  },
  {
    title: 'Подбор по ответам',
    pictures: ['editor-quiz'],
    steps: [
      [
        'Напишите вопросы',
        'В «Предложении» выберите «Подбор». Три готовых вопроса можно изменить. Всего бывает от 2 до 5 вопросов, у каждого от 2 до 4 ответов.',
      ],
      [
        'Отметьте подарки',
        'Под каждым ответом нажмите подарки, которые к нему подходят. Гость получит тот, у которого больше совпадений. При равном счёте выигрывает подарок выше в списке.',
      ],
      [
        'Поставьте лимит дорогому подарку',
        'Здесь нет случайности: одинаковые ответы дают одинаковый подарок. Когда лимит закончится, гость получит следующий подходящий.',
      ],
    ],
    note: 'О здоровье не спрашивайте: диагнозы, беременность и аллергии обсуждают на приёме. Ответы гостей не сохраняются, в заявке виден только подарок.',
  },
  {
    title: 'Приглашение',
    pictures: ['editor-invite'],
    steps: [
      [
        'Оставьте один подарок',
        'Приглашение подходит для консультации новым гостям, дня открытых дверей или вечера в клинике. Гость сразу видит, что получит, и оставляет телефон.',
      ],
      [
        'Добавьте мероприятие',
        'Включите «Это мероприятие», укажите дату, время по Москве и место. На билете появится кнопка «В календарь». Билет действует до конца этого дня.',
      ],
      [
        'Задайте количество мест',
        'Когда места закончатся, страница скажет об этом. На стойке найдите гостя и нажмите «Отметить приход».',
      ],
    ],
    note: 'Если дату перенесли, в выданных билетах останется прежняя. Найдите этих гостей в «Заявках», предупредите их и нажмите «Продлить срок», иначе билет перестанет действовать.',
  },
  {
    title: 'Проверка сертификата',
    pictures: ['editor-review'],
    steps: [
      [
        'Пройдите тестовый розыгрыш',
        'Проверьте игру и вторую попытку, если она включена. Тестовый код TEST-0000 нельзя погасить. Заявка не создаётся, остатки сохраняются.',
      ],
      [
        'Сверьте каждый подарок',
        'На вкладке «Проверка» выберите подарок для предпросмотра. Сверьте сумму, услугу, срок и ссылку на запись. Посмотрите состояния после погашения и истечения срока.',
      ],
      [
        'Исправьте замечания',
        'Нажмите на предупреждение, чтобы перейти к полю. На снимке указан минимальный чек 18 000 ₽. О нём нужно рассказать гостю в условиях до розыгрыша.',
      ],
    ],
    note: 'Сохраните черновик. Перед публикацией замените учебные тексты и проверьте согласованные правила, документы и реквизиты клиники.',
  },
  {
    title: 'Ссылка и QR-код',
    pictures: ['campaigns'],
    steps: [
      [
        'Опубликуйте акцию',
        'Нажмите «Опубликовать», сверьте изменения и подтвердите. После первой публикации откроется окно «Акция опубликована» со ссылкой. Позже его можно открыть через «Ссылка и Tilda».',
      ],
      [
        'Выберите место размещения',
        'Для сообщения скопируйте ссылку на конкретную акцию. Для стойки откройте «QR на стойке» и скачайте PNG или SVG. Для блока T123 используйте «Код для Tilda».',
      ],
      [
        'Проверьте адрес на телефоне',
        'Откройте ссылку и отдельно отсканируйте распечатанный QR-код. Проверьте название и дату. До старта гость увидит сообщение о начале акции.',
      ],
    ],
    note: 'На опубликованной странице выдача настоящая. При ошибке поставьте акцию на паузу. После исправления опубликуйте изменения и отдельно возобновите акцию.',
  },
  {
    title: 'Что видит гость',
    label: 'Путь гостя',
    pictures: ['guest-certificate'],
    steps: [
      [
        'Получение',
        'Гость подтверждает участие на сайте или в подключённом чате. При второй попытке можно сравнить два подарка и выбрать один. Бронь действует до пяти минут.',
      ],
      [
        'Запись',
        'На сертификате видны подарок, ограничения, последняя дата и код. В примере скидка 4 000 ₽ действует при чеке от 12 000 ₽. Кнопка «Записаться» открывает онлайн-запись.',
      ],
      [
        'Повторное открытие',
        'Если гость уже получал подарок, предложите открыть прежнюю ссылку в том же браузере или найти сообщение бота. Для поиска на стойке попросите код или телефон.',
      ],
    ],
    note: 'Гость может скопировать код. Для сертификата, полученного в чате без номера телефона, потребуется индивидуальный код.',
  },
  {
    title: 'После визита',
    label: 'Путь гостя',
    pictures: ['guest-after', 'guest-thanks'],
    steps: [
      [
        'Добавьте ссылки на отзывы',
        'В «Настройках» найдите «Отзывы после визита» и вставьте адреса клиники в Яндекс Картах, 2ГИС и ПроДокторов. Пустые поля гость не увидит.',
      ],
      [
        'Предложите QR на стойке',
        'После погашения под карточкой появится QR. Гость наводит камеру и попадает на страницу «Спасибо за визит». На использованном сертификате есть та же ссылка.',
      ],
      [
        'Пригласите снова',
        'На погашенном сертификате гость может записаться ещё раз или отправить акцию подруге.',
      ],
    ],
    note: 'Не обещайте за отзыв скидку или бонус: площадки удаляют такие отзывы.',
  },
  {
    title: 'Кому позвонить',
    pictures: ['call'],
    steps: [
      [
        'Откройте «Сегодня»',
        'Сначала идут гости с новыми подарками, затем те, у кого скоро истечёт срок. Справа видны итоги дня и число выданных сертификатов по акциям.',
      ],
      [
        'Сверьте заявку',
        'Нажмите на строку, чтобы проверить подарок и историю. Перед звонком убедитесь, что с гостем можно связаться по этому вопросу. Значок трубки открывает набор номера.',
      ],
      [
        'Отметьте итог',
        'Выберите «Записан на приём», «Не дозвонились», «Перезвонить позднее» или «Отказ». Если гость не ответил, заявка переместится в конец очереди. После «Перезвонить позднее» гость вернётся в неё за три дня до окончания срока.',
      ],
    ],
    note: 'Назначенную запись ведите в SQNS. Отметка о записи убирает гостя из очереди звонков. Сертификат остаётся действующим до погашения или окончания срока.',
  },
  {
    title: 'Работа с заявками',
    pictures: ['leads'],
    steps: [
      [
        'Найдите гостя',
        'Введите имя, телефон или код. Фильтр «Ждут записи» оставляет заявки с действующими сертификатами на этапах «Новая» и «Связались».',
      ],
      [
        'Откройте карточку',
        'Сверьте акцию, источник, код и срок. Отметьте этап работы. В заметках фиксируйте только организационные детали, например время повторного звонка.',
      ],
      [
        'Выгрузите нужный период',
        'Выберите событие и даты, затем нажмите «Применить». Внизу раскройте «Выгрузить заявки для бухгалтерии». CSV и XLSX включают все страницы с выбранными фильтрами.',
      ],
    ],
    note: 'Храните выгрузку в разрешённом месте. Стирание заявки в кабинете не удаляет скачанные файлы. Не вносите в заметки медицинские сведения.',
  },
  {
    title: 'Погашение на стойке',
    label: 'Ресепшен',
    pictures: ['redeem'],
    steps: [
      [
        'Найдите сертификат',
        'Введите код или последние четыре цифры телефона. Нажмите Enter. Если совпадений несколько, уточните номер или индивидуальный код. Для общего кода нужен телефон.',
      ],
      [
        'Проверьте условия',
        'Дождитесь статуса «Можно погасить». Сверьте гостя, услугу и дату. В примере при чеке ниже 18 000 ₽ применить скидку 6 000 ₽ нельзя.',
      ],
      [
        'Подтвердите один раз',
        'Нажмите «Погасить подарок», затем «Подтвердить погашение». Проверьте статус «Погашен» и журнал смены. Отразите операцию в SQNS по правилам клиники.',
      ],
    ],
    note: 'Если связь прервалась, сначала повторите поиск. Если код уже погашен, истёк или аннулирован, остановитесь и позовите администратора.',
  },
  {
    title: 'Как читать отчёт',
    pictures: ['analytics'],
    steps: [
      [
        'Воронка участия',
        'За 30 дней было 548 входов. Гости получили 289 сертификатов и погасили 86 из них. Воронка группирует гостей по дате входа.',
      ],
      [
        'Оценка суммы чеков',
        'В 34 случаях из 86 в условиях указан минимальный чек. После вычета скидок получается от 287 000 ₽. Остальные 52 погашения в расчёт не входят. Выручку сверяйте по кассе.',
      ],
      [
        'Выдачи и погашения',
        'За период погашено 113 сертификатов, включая выданные раньше. Нажмите на число со стрелкой, чтобы открыть заявки.',
      ],
    ],
    note: 'Чтобы сравнить акции, выберите «Все акции» и один период. В таблице сравнения нажмите название акции для отчёта или число для перехода к заявкам.',
  },
  {
    title: 'Если что-то пошло не так',
    label: 'Памятка',
    steps: [
      [
        'Ссылка ведёт на другую акцию',
        'Откройте «Акции», найдите нужную строку и заново скопируйте ссылку через «Ссылка и Tilda». Проверьте короткий адрес. Корневой адрес сайта может открывать другую доступную акцию.',
      ],
      [
        'Выдача недоступна',
        'Проверьте дату и время по Москве, статус, остаток подарков и выбранный способ получения. Если акция приостановлена, публикация изменений сама по себе её не возобновит.',
      ],
      [
        'Гость уже получал подарок',
        'Попросите код или уточните телефон. Проверьте срок и статус найденного сертификата. Если данные не совпадают, передайте вопрос администратору.',
      ],
      [
        'Погасили по ошибке',
        'Администратор открывает карточку в «Заявках», выбирает «Отменить погашение» или «Снять отметку о приходе», указывает причину и подтверждает действие. Проверьте срок повторно и сверьте запись в журнале.',
      ],
      [
        'Запрос на удаление данных',
        'Передайте запрос администратору. Сверьте личность и объём запроса по процедуре клиники. Удаление аннулирует действующие сертификаты в выбранных записях. Повторный поиск поможет проверить результат.',
      ],
    ],
    note: 'Если ошибка повторяется, передайте оператору время и номер запроса requestId, если он виден. Уберите из сообщения имена, телефоны и коды гостей.',
    after: `<p class="link"><a href="${DOCS}guide.md">Полная инструкция для команды и оператора</a></p>`,
  },
]
const FIRST = 3
const number = (index) => String(index + FIRST).padStart(2, '0')
const desk = number(PAGES.findIndex((page) => page.title === 'Погашение на стойке'))

/** The rouble sign lives in the extended Latin files. */
const RANGES = {
  cyrillic: 'U+0400-04FF,U+2116',
  latin: 'U+0000-00FF,U+2000-206F,U+2190-2193',
  'latin-ext': 'U+20BD',
}
const font = (name, path) => {
  const [family, weights] = name
  return Object.entries(RANGES)
    .map(([subset, range]) => {
      const data = readFileSync(require.resolve(path.replace('*', subset))).toString('base64')
      return `@font-face{font-family:${family};font-weight:${weights};src:url(data:font/woff2;base64,${data});unicode-range:${range}}`
    })
    .join('')
}
const picture = async (name) => {
  const image = sharp(file(`showcase/${name}.webp`)).resize({
    width: 1920,
    withoutEnlargement: true,
  })
  const { data, info } = await image
    .jpeg({ quality: 84, chromaSubsampling: '4:4:4' })
    .toBuffer({ resolveWithObject: true })
  const phone = info.height > info.width ? ' class="phone"' : ''
  return `<img${phone} src="data:image/jpeg;base64,${data.toString('base64')}" alt="">`
}

// Short words stay with the word that follows them, numbers with their units.
const typo = (text) =>
  text
    .replace(/(^|[\s«(])([а-яё]{1,2})\s(?=\S)/giu, '$1$2\u00a0')
    .replace(/(\d)\s(?=[₽%])/gu, '$1\u00a0')
    .replaceAll('TEST-0000', 'TEST\u20110000')

const steps = (items) =>
  `<ol>${items
    .map(
      ([title, text], i) =>
        `<li><b>${String(i + 1).padStart(2, '0')}</b><div><h2>${typo(title)}</h2><p>${typo(text)}</p></div></li>`
    )
    .join('')}</ol>`

const sheet = async (page, index) => `<section id="p${number(index)}">
  <header><strong>Re’Me Clinic</strong><span>${page.label ?? 'Администратор'}</span></header>
  <h1>${typo(page.title)}</h1>
  ${page.pictures ? `<figure>${(await Promise.all(page.pictures.map(picture))).join('')}</figure>` : ''}
  ${steps(page.steps)}
  <aside>${typo(page.note)}</aside>${page.after ?? ''}
  <footer><a href="#contents">Содержание</a><span>Колесо подарков&ensp;/&ensp;${number(index)}</span></footer>
</section>`

const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<title>Колесо подарков — руководство для команды Re’Me Clinic</title><style>
${font(['Geologica', '100 900'], '@fontsource-variable/geologica/files/geologica-*-wght-normal.woff2')}
${font(['Golos', '400 900'], '@fontsource-variable/golos-text/files/golos-text-*-wght-normal.woff2')}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:400 16.2px/23px Golos;color:#262521}
p,aside{text-wrap:pretty}
section{position:relative;width:210mm;height:296.9mm;padding:46px 57px 0;break-after:page;overflow:hidden}
section:last-child{break-after:auto}
a{color:#1d5247;text-underline-offset:3px;text-decoration-thickness:1px}
header{display:flex;justify-content:space-between;align-items:baseline;height:40px;border-bottom:1px solid #d6cec3}
header strong{font:500 17px/24px Geologica;color:#163d34;letter-spacing:-.01em}
header span{font-size:14px;color:#716451}
h1{font:400 37px/44px Geologica;color:#450d19;letter-spacing:-.025em;margin:20px 0 20px}
figure{display:flex;justify-content:center;gap:26px}
figure img{display:block;width:100%;border:1px solid #ddd7cf;border-radius:10px}
figure img.phone{width:auto;height:470px;border-radius:14px}
ol{list-style:none;margin-top:18px;display:grid;gap:14px}
li{display:grid;grid-template-columns:40px 1fr}
li b{font:400 17px/22px Geologica;color:#85684c}
h2{font:500 18px/24px Geologica;color:#184238;letter-spacing:-.01em;margin-bottom:4px}
aside{margin-top:20px;padding:14px 20px;border-left:3px solid #b69b74;background:#f6f3ed;font-size:15px;line-height:21px}
.link{margin-top:22px}
footer{position:absolute;inset:auto 57px 34px;display:flex;justify-content:space-between;padding-top:14px;border-top:1px solid #d6cec3;font-size:13px;line-height:16px;color:#5b5b50}
footer a{text-decoration:none}
.memo ol{gap:24px;margin-top:26px}
.contents>p{max-width:640px}
nav{margin:22px 0 0}
nav a{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #ddd6cd;font:400 18px/25px Geologica;text-decoration:none;letter-spacing:-.01em}
nav span{color:#85684c}
.contents .server{margin-top:20px;font-size:14.5px;line-height:21px;color:#615d54}
.cover{background:#360911;color:#fff;padding:54px 57px}
.cover header,.cover footer{border:0;color:#ebccaa;font:400 16px/20px Geologica}
.cover header span,.cover footer a,.cover footer span{color:#ebccaa;font:400 16px/20px Geologica}
.cover header strong{color:#ebccaa;font:400 16px/20px Geologica}
.cover h1{font-size:73px;line-height:84px;color:#fff;letter-spacing:-.045em;margin:52px 0 26px}
.cover p{font-size:22px;line-height:31px;color:#faebdf}
.cover figure{position:absolute;inset:373px 0 auto;border-block:1px solid #81515a}
.cover figure img{border:0;border-radius:0}
.cover footer{inset:auto 57px 172px;padding:0}
</style></head><body>
<section class="cover"><header><strong>Re’Me Clinic</strong><span>Руководство для команды</span></header>
<h1>Колесо подарков</h1><p>Как запустить акцию, связаться с${'\u00a0'}гостем<br>и${'\u00a0'}погасить сертификат на${'\u00a0'}стойке</p>
<figure>${await picture('guest-desktop')}</figure>
<footer><a href="#contents">К содержанию →</a><span>Декабрь 2026</span></footer></section>
<section class="contents" id="contents"><header><strong>Re’Me Clinic</strong><span>Навигация</span></header>
<h1>С${'\u00a0'}чего начать</h1>
<p>${typo(`Администратор начинает с настройки акции. Для работы на стойке откройте страницу ${desk}. Заголовки ниже ведут к нужному разделу.`)}</p>
<nav>${PAGES.map((page, i) => `<a href="#p${number(i)}">${page.title}<span>${number(i)}</span></a>`).join('')}</nav>
<aside>${typo('На снимках показаны вымышленные гости, телефоны, коды и результаты. Для обучения используйте тестовый розыгрыш в редакторе.')}</aside>
<p class="server">Для оператора сервера доступны <a href="${DOCS}guide.md">установка и${'\u00a0'}настройка</a>, а${'\u00a0'}также <a href="${DOCS}operations.md">инструкции по${'\u00a0'}эксплуатации</a>. Перед запуском проверьте доступ сотрудников, документы клиники и${'\u00a0'}резервное копирование.</p>
<footer><a href="#contents">Содержание</a><span>Колесо подарков&ensp;/&ensp;02</span></footer></section>
${(await Promise.all(PAGES.map(sheet))).join('\n').replace(`id="p${number(PAGES.length - 1)}"`, `class="memo" $&`)}
</body></html>`

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.setContent(html)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  // A page that grew past its sheet would lose its last lines in print.
  const crowded = await page.evaluate(() =>
    [...document.querySelectorAll('section:not(.cover)')]
      .filter((section) => {
        const footer = section.querySelector('footer').getBoundingClientRect().top
        const last = section.querySelector('footer').previousElementSibling
        return last.getBoundingClientRect().bottom > footer - 12
      })
      .map((section) => section.querySelector('h1').textContent)
  )
  if (crowded.length) throw new Error('Does not fit its page: ' + crowded.join(', '))
  await page.pdf({
    path: process.argv[2] ?? file('guide.pdf'),
    printBackground: true,
    preferCSSPageSize: true,
    tagged: true,
    outline: true,
  })
} finally {
  await browser.close()
}
