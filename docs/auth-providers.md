# Спецификация: провайдеры внешней авторизации

Документ описывает контракт между SPA (Nuxt, этот репозиторий) и Laravel-бэкендом
для входа/регистрации через внешних провайдеров (VK, MAX, …).

Общие правила применимы ко всем провайдерам; далее — конкретика по VK первого этапа.

---

## 1. Архитектура и ограничения

- Аутентификация — **Laravel Sanctum в cookie-режиме** (`nuxt.config.ts`, блок `sanctum`,
  `mode: 'cookie'`). Сессия — HttpOnly-cookie Sanctum, отдельного bearer-токена нет.
- SPA работает под `app.baseURL = '/app/'`, API и `/sanctum` — same-origin на Laravel.
- **Вся серверная часть OAuth живёт на бэке.** Фронт никогда не держит `client_secret`,
  не обменивает `code` на токен и не выдаёт сессию. Фронт умеет только:
  1. инициировать редирект на бэкенд-эндпоинт старта;
  2. обработать возврат на страницу (query-флаги) и при необходимости дозаполнить профиль.
- Основная идентификация пользователя — **email** (`users.email` unique).
  Пароль для OAuth-пользователей может быть `null`.

---

## 2. Общий поток (sequence)

```
Браузер (SPA)                 Бэкенд (Laravel)                 Провайдер (VK)
     |                            |                                |
     | клик "Войти через VK"      |                                |
     | GET /api/auth/vk/redirect ->|                                |
     |                            | 302 https://oauth.vk.com/... ->|
     |<---------- 302 от бэка ---------                           |
     |                                                            |
     | --------------------- пользователь авторизуется ---------->|
     |                            |                                |
     |                            |<- GET /api/auth/vk/callback?code&state
     |                            |   1. проверить state           |
     |                            |   2. code -> access_token      |
     |                            |   3. получить профиль VK       |
     |                            |   4. найти/создать User        |
     |                            |   5. Auth::login + Sanctum     |
     |                            |      (Set-Cookie)              |
     |<- 302 на фронт (или на /app/signup?vk_incomplete=...)      |
     |                            |                                |
     | GET /api/user (sanctum) -> |                                |
     |<------- пользователь ----- |                                |
```

---

## 3. Общий контракт эндпоинтов

Префикс — `/api/auth/{provider}`, где `{provider}` ∈ `vk`, `max`, … (slug провайдера).

### 3.1. Старт — `GET /api/auth/{provider}/redirect`

- Бэк формирует authorize-URL провайдера с `client_id`, `redirect_uri`, `scope`, `state`
  (CSRF, сохраняется в сессии).
- Отвечает `302` на провайдера.
- **Фронт:** `window.location.href = ${apiBase}/auth/{provider}/redirect`
  (полный путь, т.к. `/api` проксируется на Laravel).

### 3.2. Возврат — `GET /api/auth/{provider}/callback?code&state&...`

Провайдер вызывает этот адрес. Бэк:

1. Проверяет `state` (несовпадение → редирект на `/app/signup?{provider}_error=invalid_state`).
2. Обменивает `code` на `access_token`, получает профиль.
3. Резолвит пользователя (см. раздел 5).
4. Логинит (Sanctum cookie) и **редиректит на фронт**:
   - успех: `302 /app/` (либо `/app/verify-email`, если требуется подтверждение email);
   - нужен дозаполнение профиля: `302 /app/signup?vk_incomplete=<one-time-token>`;
   - ошибка: `302 /app/signup?vk_error=<code>`.

> Пользователь в этот момент уже авторизован (cookie выставлена) — фронт после успешного
> callback просто видит пользователя через `useSanctumAuth().user`.

### 3.3. Дозаполнение профиля — `POST /api/auth/{provider}/complete`

Нужен только если провайдер не вернул email.

Запрос:
```json
{ "token": "<one-time-token из vk_incomplete>", "email": "user@example.com", "name": "Иван" }
```

Ответ `200`: пользователь создан/обновлён, Sanctum-сессия установлена (Set-Cookie).
Тело — объект пользователя (как `/api/user`).

Ошибки:
- `422` — валидация (`email` занят, невалиден и т.п.);
- `410` — токен истёк/использован.

### 3.4. Отвязка (future, не для этапа 1)

`DELETE /api/auth/{provider}/unlink` — отвязать провайдера от текущего пользователя.

---

## 4. Параметры фронта

Query-флаги, которые фронт читает на странице `/signup` (и `/login`):

| Параметр | Значение | Действие фронта |
|---|---|---|
| `vk_incomplete` | one-time-token | Показать форму дозаполнения email/name |
| `vk_error` | код ошибки (см. ниже) | Показать тост с сообщением |

Коды ошибок (`{provider}_error`):

| Код | Причина | Текст (ru) |
|---|---|---|
| `access_denied` | пользователь отклонил авторизацию | Вход отменён |
| `invalid_state` | несовпадение state / CSRF | Сессия устарела, попробуйте снова |
| `provider_error` | ошибка провайдера / обмен кода | Не удалось получить данные от провайдера |
| `email_taken` | email уже занят другим аккаунтом | Этот email уже используется |
| `unknown` | прочее | Не удалось войти |

---

## 5. Правила резолва пользователя (на бэке)

Универсально для всех провайдеров. Для провайдера `X` колонка `<provider>_id`
(e.g. `vk_id`, `max_id`), уникальная, nullable.

1. Найти `User` по `<provider>_id` → **логин**.
2. Иначе, если провайдер вернул `email` и такой `User` существует → **привязать** `<provider>_id` к нему → **логин**.
3. Иначе, если `email` есть → **создать** `User` (`<provider>_id`, `email`, `name`, `password=null`, `email_verified_at=now()`) → **логин**.
4. Иначе (email нет) → сохранить данные профиля под one-time-token в кэше/сессии → **редирект на дозаполнение** (3.3).

Замечания:
- `email_verified_at` для провайдеров с подтверждённым email можно ставить `now()`
  (VK отдаёт только подтверждённый email при наличии scope `email`).
- Совпадение по email считается доверенным (так работает «вход + создание»).
  Если требуется строже — ввести подтверждение по email-письму перед привязкой.

---

## 6. VK (этап 1)

- OAuth 2.0: `https://oauth.vk.com/authorize`, токен — `https://oauth.vk.com/access_token`
  (или VKID `https://id.vk.com/...` — выбор на стороне бэка).
- Scope: `email` (без него email почти всегда пустой).
- Поля профиля VK: `user_id`, `email?`, `first_name`, `last_name`.
- `redirect_uri` — `https://<домен>/api/auth/vk/callback` (регистрируется в приложении VK).
- Колонка в БД: `users.vk_id` (string, unique, nullable).
- Имя нового пользователя: `"{first_name} {last_name}".trim()`.

Кнопка на фронте: `useRegProviders()` → провайдер `vk`, `enabled: true`.

---

## 7. MAX (этап 2, пока заглушка)

- Провайдер `max`, эндпоинты по тому же контракту `/api/auth/max/*`.
- Колонка `users.max_id`.
- На фронте: `enabled: false` (кнопка скрыта до готовности бэка).

---

## 8. Фронтенд-реализация

- `app/composables/useRegProviders.ts` — реестр провайдеров:
  ```ts
  interface RegProvider {
    key: 'vk' | 'max'
    label: string
    icon?: string
    enabled: boolean
    onClick: () => void
  }
  ```
  Неактивные провайдеры в `UAuthForm` не передаются.
- `app/pages/signup.vue`:
  - читает `?vk_incomplete` → показывает форму дозаполнения (`POST /auth/vk/complete`);
  - читает `?vk_error` → тост, затем `router.replace` очищает query.
- После успешной авторизации редирект на `route.query.redirect` или `/`.
