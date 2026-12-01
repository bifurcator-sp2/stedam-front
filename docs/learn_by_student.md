# Прохождение урока учеником — `app/components/learn/LearnProcessor.vue`

Документ описывает, как устроен компонент `LearnProcessor.vue`: как он поднимает
прохождение, грузит снапшот урока, **как подгружает сохранённые ответы (штрихи)
и «просаживает» их в белые доски блоков-заданий**, а также как собирает и
сохраняет обратно.

> Ключевая мысль: `LearnProcessor` **никогда не трогает доски напрямую через DOM**.
> Он получает массив документов-ответов `answers[i]` (по одному на доску, в порядке
> блоков) и передаёт его в `ConstructorLesson` пропом `:answers`. Дальше распределение
> по доскам происходит внутри — через **реестр белых досок** (`useLessonWhiteboards`).
> Все «геометрические» данные (высоты, ширины, зоны ответа, поля тетради) читаются и
> пишутся в доски через методы, экспозеженные `ConstructorLesson` (`lessonRef`).

---

## 1. Роль компонента и точки входа

`LearnProcessor` — «страница прохождения» одного урока. Проп у него один:

```ts
// LearnProcessor.vue:19-21
const props = defineProps<{ lessonId: number }>()
```

Цепочка старта:

```ts
// LearnProcessor.vue:474
watch(() => props.lessonId, beginLesson, { immediate: true })
```

То есть при выборе урока (страница `/learn/...`) и при смене `lessonId` автоматически
запускается `beginLesson()` (`LearnProcessor.vue:337-472`).

Зависимости, которые компонент достаёт в `setup` (`LearnProcessor.vue:23-26`):

| Хук | Назначение |
|-----|-----------|
| `useRouter()` | возврат к списку уроков (`goBack`) |
| `useLearnApi()` | запросы `begin / snapshot / saveLearn / markDone / getAnswers` |
| `useRuntimeConfig()` | origin бэкенда для относительных `/storage/...` |
| `useToast()` | тосты об ошибках сохранения |

Плюс косвенно: `useSanctumAuth()` (текущий пользователь), `useLearnDBcache()` (IndexedDB).

---

## 2. Общая схема `beginLesson()` (пошагово)

`beginLesson` — это последовательность шагов с прелоадером. Каждый шаг держит
индикатор минимум `MIN_STAGE_MS = 1000` мс (`LearnProcessor.vue:99`). Есть защита
от гонок через номер прогона `runKey` (`LearnProcessor.vue:131`): всё, что пришло
от устаревшего прогона, игнорируется (`if (!isCurrent()) return`).

Шаги (`LearnProcessor.vue:337-472`):

1. **Сброс состояния** (`345-354`): обнуляются `currentLearnId`, `answers`,
   `learnRecord`, `lessonHeights`, `heightsApplied`, `snapshot`, ошибки.
2. **Шаг «Обработка данных»** (`356-358`): `setStage(...)`, `beginPending = true`,
   сразу идём в `POST /learn/begin`.
   - `learnId = learnIdFrom(await learnApi.begin(props.lessonId))` — `beginLesson:365`.
   - `learnIdFrom` (`176-181`) устойчиво вытаскивает id из ответа (`learn_id/learn/id`).
   - Ошибка → `beginError`, `failed = true`.
3. **Загрузка ответов** (`376-393`):
   - Если `begin` успешен и `userId` известен → `answers.value = await loadAnswers(userId, learnId)`.
   - Иначе (урок не стартовал, но мог быть нарисован раньше) → `answers.value = await loadCachedAnswers()`
     (берёт `answers` из последней записи урока в IndexedDB).
4. **Загрузка сохранённого экземпляра learn** (`395-402`):
   - `learnRecord.value = await loadLearnRecord(userId, props.lessonId)`;
   - `lessonHeights.value = heightsFromRecord(learnRecord.value)` — высоты досок из
     документов ответов (`whiteboard_height`).
5. До-пауза, чтобы шаг висел ≥ 1 с (`404-406`).
6. **Шаг «Загрузка урока»** (`416-446`): снимаем прелоадер первого шага, тиком
   поднимаем новый (чтобы оверлей успел сменить подпись), запускаем бегущие фразы
   `startPhrases` и идём в `GET /learn/snapshot/{learn}`:
   ```ts
   snapshot.value = await learnApi.snapshot((learnId ?? savedLearnId)!)
   ```
   здесь `savedLearnId = learnId ?? await cachedLearnId()` (`383`) — запасной id
   прохождения из кэша, если `begin` не вернул id.
7. Финальная фраза на `FINAL_PHRASE_MS = 350` мс (`443-446`).
8. **Перед снятием прелоадера** — просадка высот и полей (см. раздел 5):
   `applyLessonHeights()` дважды (`460-463`) и `applyLessonMargins()` дважды (`466-469`).
9. `loading.value = false` — оверлей снят, урок виден ученику с уже
   восстановленными штрихами/высотой/полями.

Если на шаге 2 / 6 была ошибка — вместо урока рендерится блок ошибки
(`LearnProcessor.vue:719-749`) с кнопкой «Попробовать снова» (если статус < 500).

---

## 3. Откуда берутся ответы (штрихи)

### 3.1 Что такое «ответ»

**Ответ = `InkDocument` одной белой доски** (`app/types/ink.ts`):

```ts
interface InkDocument {
  version: 1
  strokes: InkStroke[]              // сами штрихи (точки x/y/pressure)
  answer_size?: number              // позиция линии «Зона ответа», px от верха
  margin_size?: number              // отступ «полей тетради» от правого края, px
  whiteboard_height?: number | null // высота доски на момент сохранения
  whiteboard_width?: number | null  // ширина доски на момент сохранения
}
```

`answers` — это **массив `InkDocument`**, где **индекс = порядок блока-доски** в уроке.
Т.е. `answers[i]` — это рисунок на `i`-й белой доске (задании) урока.

### 3.2 Источники ответов в `LearnProcessor`

Два пути, оба через IndexedDB (`useLearnDBcache`):

- **Основной** — `loadAnswers(userId, learnId)` (`223-229`):
  ```ts
  return toAnswers(await learnApi.getAnswers(userId, learnId))
  ```
  `getAnswers` читает запись `learns` по ключу `[user_id, id]` и отдаёт её `answers`.

- **Запасной** — `loadCachedAnswers()` (`317-319`): берёт `answers` из последней
  записи урока (`[user_id, lesson_id]`), если `begin` не дал `learn_id`.

`toAnswers(raw)` (`190-199`) нормализует массив: строки парсит как JSON, пустые/битые
(без `strokes`) выкидывает. После этого `answers.value` — уже чистый массив `InkDocument[]`.

Важно: сами штрихи **не загружаются с сервера синхронно**. Кэш `learns` заполняется
`/learn/begin` (если запись ещё не было — она приходит целиком вместе с `answers`)
и `saveLearn` (при каждом сохранении). Поэтому `loadAnswers` — это чтение из IndexedDB.

### 3.3 Где хранится кэш (`useLearnDBcache.ts`)

БД `stedam`, две таблицы:

| Store | Ключ | Индекс |
|-------|------|--------|
| `lesson_snapshots` | `[user_id, learn_id]` | — |
| `learns` | `[user_id, id]` | `by_user_lesson` по `[user_id, lesson_id]` |

- `getLearn(userId, lessonId)` (`195-197`) — читает по индексу `[user_id, lesson_id]`.
  Т.е. **это lookup по id урока**, а не по `learn_id`. Поэтому `loadLearnRecord`
  передаёт `props.lessonId` (см. `Learns:234-240`, комментарий `231-233`).
- `getAnswers(userId, learnId)` (`205-208`) — читает по ключу `[user_id, id]`
  (нужен именно `learn_id`).
- `updateLearnAnswers(userId, learnId, answers)` (`213-236`) — точечно обновляет
  `answers` записи `learns` (используется при сохранении).

Все операции «мягкие»: при недоступной IndexedDB чтение вернёт `null`/`[]`, запись
молча пропустится.

---

## 4. Как `LearnProcessor` передаёт ответы в урок

В шаблоне (`LearnProcessor.vue:752-762`) `answers` уходят одним пропом:

```html
<ConstructorLesson
  v-else-if="lessonModel"
  ref="lessonRef"
  :model-value="lessonModel"
  :answers="answers"
  :lesson-types="lessonTypes"
  :is-read-only="false"
  mode="learn"
  @whiteboard-stroke-complete="save(true)"
/>
```

- `ref="lessonRef"` — интерфейс (см. `LearnProcessor.vue:29-41`) для чтения/записи
  штрихов, высот, ширин, зон ответа и полей через `defineExpose` у `ConstructorLesson`.
- `:answers="answers"` — массив документов-ответов (раздел 3).
- `mode="learn"` — режим ученика: доска показывает «Зону ответа» и «поля тетради».
- `@whiteboard-stroke-complete` → `save(true)`: после каждого нового штриха ответы
  **тихо** пишутся в IndexedDB (см. раздел 8).

---

## 5. ПОДРОБНО: просадка штрихов в белые доски блоков-заданий

Это самый важный раздел. Ниже — точная цепочка от `answers` до пикселей на канвасе.

### 5.1 Реестр белых досок (`app/composables/useLessonWhiteboards.ts`)

`ConstructorLesson` при создании **предоставляет реестр** потомкам
(`Constructor/Lesson.vue:83`):

```ts
const whiteboards = provideLessonWhiteboards()
```

`provideLessonWhiteboards()` (`useLessonWhiteboards.ts:282-286`) создаёт
`createLessonWhiteboardsRegistry()` и кладёт под `InjectionKey`
`LESSON_WHITEBOARDS_KEY = Symbol('lesson-whiteboards')` (`104-105`).

Внутри реестра (`createLessonWhiteboardsRegistry`, `107-279`):

```ts
const byBlock = new Map<string, WhiteboardHandle[]>() // blockLocalId -> доски
const blockOrder = new Map<string, number>()         // blockLocalId -> номер блока
let answers: InkDocument[] = []                      // ответы прохождения
const applied = new WeakSet<WhiteboardHandle>()      // кому уже проставлено
let seq = 0
```

### 5.2 Регистрация блоков и досок (кто и в каком порядке)

Порядок важен: `answers[i]` матчится к доске **по позиции в общем списке досок**.

1. **Регистрация блока** — `BlockRenderer.vue:66-74`:
   ```ts
   const { sync: syncBlock } = useLessonWhiteboardBlock(() => blockLocalId.value)
   onMounted(syncBlock)
   watch(blockLocalId, syncBlock)
   ```
   `useLessonWhiteboardBlock` (`289-302`) вызывает `registry.registerBlock(localId)`.
   `registerBlock` (`149-155`) выдаёт блоку порядковый номер `seq++` в порядке
   монтирования (= порядок блоков в уроке).

2. **Регистрация доски** — `ContentTypes/test.vue:69-78`:
   ```ts
   function registerCurrentWhiteboard() {
     const wb = whiteboardRef.value
     if (!wb || !props.blockLocalId) return
     ;(wb as unknown as WhiteboardHandle).onHeightChange = onHeightChange
     registeredWb = wb
     registerWhiteboard(wb)               // из useLessonWhiteboard(...)
   }
   ```
   `useLessonWhiteboard` (`305-324`) сначала делает `unregisterWhiteboard(wb)` (на случай
   смены `localId`), затем `registry.registerWhiteboard(localId, wb)`. Внутри
   (`157-164`) доска добавляется в список своего блока, и **сразу вызывается
   `applyAnswer(wb)`** — на случай, если ответы пришли раньше, чем доска отрисовалась.

3. **Упорядоченный список досок** — `getWhiteboards()` (`177-181`):
   ```ts
   return [...blockOrder.entries()]
     .sort((a, b) => a[1] - b[1])            // блоки по номеру
     .flatMap(([localId]) => byBlock.get(localId) ?? []) // доски блока в порядке регистрации
   ```
   Именно этот порядок = порядок `answers` и всех «массивных» методов
   `ConstructorLesson` (`getWhiteboardStrokes/Heights/Widths/...`).

### 5.3 Раздача ответов доскам (watch на `answers`)

В `ConstructorLesson` на `answers` стоит вотчер с `immediate` (`Lesson.vue:118-120`):

```ts
watch(() => props.answers, list => whiteboards.setAnswers(list ?? []), { immediate: true })
```

`setAnswers` (`useLessonWhiteboards.ts:133-137`):

```ts
function setAnswers(list) {
  answers = Array.isArray(list) ? list : []
  if (!answers.length) return
  for (const wb of getWhiteboards()) applyAnswer(wb)
}
```

Т.е. при каждом изменении `:answers` (а `answers.value` в `LearnProcessor`
заменяется целиком новым массивом в `beginLesson`) реестр проходит по всем уже
известным доскам и пытается применить её документ.

### 5.4 `applyAnswer` — сердце просадки

`useLessonWhiteboards.ts:119-131`:

```ts
function applyAnswer(wb) {
  if (applied.has(wb)) return                 // уже проставлено — не перетираем
  if (typeof wb.loadStrokes !== 'function') return
  const index = getWhiteboards().indexOf(wb)  // позиция доски в общем списке
  const doc = index !== -1 ? answers[index] : undefined
  if (!doc) return                            // для этой доски ответа нет — пусто
  applied.add(wb)
  wb.loadStrokes(doc)                         // ← заливаем штрихи
  if (doc.answer_size != null) wb.setAnswerSize?.(doc.answer_size)
  if (doc.margin_size != null) wb.setMarginSize?.(doc.margin_size)
}
```

Ключевые свойства:

- **Матчинг по индексу**. `answers[i]` ↦ доска с позицией `i` в `getWhiteboards()`.
  Совпадение порядка обеспечивается тем, что и `answers` пришли в порядке блоков
  (раздел 3), и доски упорядочены так же (раздел 5.2).
- **Идемпотентность**. `applied` (WeakSet) гарантирует, что в доску не будут
  повторно «вкатаны» штрихи, если пользователь уже начал рисовать, а `setAnswers`
  / `registerWhiteboard` вызовутся снова.
- **Два триггера применения**: `setAnswers` (ответы пришли после монтирования доски)
  и `registerWhiteboard` (доска пришла после ответов). Порядок прихода не важен.
- **Неполный документ = пустая доска**. Если `answers[index]` нет (`undefined`),
  `applyAnswer` тихо выходит — доска остаётся пустой и **не** помечается в `applied`
  (её могут «дозалить» позже, если ответы обновятся).
- Рядом со `strokes` из того же документа берутся `answer_size` (линия «Зона
  ответа») и `margin_size` (полоса «полей тетради») и ставятся доске.

### 5.5 `wb.loadStrokes(doc)` — что делает доска

`loadStrokes` экспозежен из `Whiteboard.vue:1592-1606`:

```ts
loadStrokes: (input) => {
  strokes.length = 0                                   // полная замена содержимого
  for (const ink of extractInkStrokes(input)) {
    strokes.push(deserializeStroke(ink, effectiveSettings.value))
  }
  lastAppliedStrokeIds = strokes.map(s => s.id)
  redoStack.length = 0
  pendingRedoId = null
  currentStroke = null
  lastMid = null
  stabilizerState = null
  redrawAll()                                          // перерисовать канвас
  syncCounters()
  emit('stroke-end', [...strokes])
}
```

Детали:

- `extractInkStrokes` (`272-276`) достаёт `input.strokes` (если пришёл документ) либо
  сам массив.
- `deserializeStroke` (`243-270`) превращает `InkStroke` в внутренний `Stroke`:
  отбрасывает невалидные точки (без `x/y`), решает про давление (`hasPressure`, если
  хоть одна точка ≠ 0.5), подставляет дефолтный цвет/размер из настроек доски.
- `redrawAll` (`567-586`) перерисовывает все штрихи на канвасе. В JS `update()` в `setup` окружении нет реактивности массива `strokes`
  к push — именно поэтому после `push` явно вызывается `redrawAll()`.

> **Важно:** `loadStrokes` — это полная замена содержимого доски, а не слияние.
> Реестр вызывает её только один раз на доску (через `applied`), иначе рисунок
> ученика был бы стёрт.

### 5.6 Высоты, ширины, «Зона ответа», «поля тетради»

Штрихи — не единственное, что нужно восстановить. Доска при загрузке должна встать
на сохранённую высоту и восстановить геометрию зон. Это делают отдельные вызовы
через `lessonRef`.

#### Высоты (`whiteboard_height`)

- `LearnProcessor` считает массив высот из `learnRecord` (`heightsFromRecord`,
  `LearnProcessor.vue:244-247`): `docs.map((doc, i) => heightOf(doc) ?? lessonHeights[i] ?? null)`,
  где `heightOf` (`202-206`) читает `doc.whiteboard_height`.
- Перед снятием прелоадера `applyLessonHeights()` (`254-258`) вызывает
  `lessonRef.value.applyWhiteboardHeights(heights)` и ставит `heightsApplied = true`.
- `ConstructorLesson.applyWhiteboardHeights` (`Lesson.vue:101-103`) → `whiteboards.setHeights(heights)`.
- `setHeights` → `applyHeights` (`useLessonWhiteboards.ts:224-238`): для каждой доски
  берёт `heights[getWhiteboards().indexOf(wb)]` и зовёт `wb.setHeight(height)`.
  - `Whiteboard.setHeight` (`1032-1038`) ставит `container.style.height` и **не эмитит
    `'resize'`** — это программная просадка, не жест пользователя.
  - Если доска ещё не смонтирована (`setHeight` вернул `false`), высота сохраняется
    в `wb.visualHeight.floor` и вызывается `onHeightChange`, чтобы контейнер дорос.
- Повторный `applyLessonHeights()` через тик (`460-463`) нужен для досок, которые
  смонтировались позже первого прохода (например, длинный список блоков).

#### Ширины (`whiteboard_width`)

Ширины при загрузке в доски не просаживаются — они нужны только при сохранении
как запасное значение (`widthOf`, `LearnProcessor.vue:217-221`; `currentWhiteboardWidths`).

#### «Зона ответа» (`answer_size`) и «поля тетради» (`margin_size`)

- `answer_size` проставляется прямо в `applyAnswer` (`useLessonWhiteboards.ts:128`)
  через `wb.setAnswerSize` (`Whiteboard.vue:1631-1635`, с зажимом `ANSWER_SIZE_MIN`).
- `margin_size` — там же (`130`) через `wb.setMarginSize` (`1639-1643`, `clampMargin`).
- Плюс `LearnProcessor` дополнительно ставит поля (розовую полосу) явно:
  `applyLessonMargins()` (`263-267`) → `lessonRef.applyWhiteboardMargins(docs.map(marginOf))`
  → `whiteboards.setMargins` → `applyMargins` (`245-252`):
  `boards.forEach((wb, i) => wb.setMarginSize(margins[i]))`. Тоже дважды через тик.
  - Почему дублируется с `applyAnswer`: `applyAnswer` обрабатывает `margin_size`
    только для досок, которым уже был применён документ (`if (!doc) return` выше),
    а `setMargins` кладёт значение в реестр и переприменяет ко всем доскам, в т.ч.
    к монтирующимся позже (`registerWhiteboard`-обёртка вызывает `applyMargins`, `262-266`).

### 5.7 Итоговая временная диаграмма просадки

```
beginLesson()
 └─ answers.value = [...]  ──────────────┐  (новый массив InkDocument[])
                                         │
<ConstructorLesson :answers> рендерится, когда snapshot готов (lessonModel появился)
 └─ provideLessonWhiteboards()
 └─ watch(answers, immediate) → whiteboards.setAnswers(answers)
                              └─ для каждой уже зарегистрированной доски → applyAnswer():
                                   answers[i].strokes      → wb.loadStrokes(doc) → redrawAll()
                                   answers[i].answer_size  → wb.setAnswerSize()
                                   answers[i].margin_size  → wb.setMarginSize()

Параллельно при монтировании каждого блока/доски:
 BlockRenderer → registerBlock(localId)        (порядок блоков)
 test.vue      → registerWhiteboard(localId, wb) → applyAnswer(wb)   ← доски, пришедшие позже
                                                    + applyHeights()/applyMargins()

Перед снятием прелоадера (lessonRef уже есть):
 applyLessonHeights()  ×2  → applyWhiteboardHeights → setHeights → wb.setHeight()  (без 'resize')
 applyLessonMargins()  ×2  → applyWhiteboardMargins → setMargins → wb.setMarginSize()
```

Что важно для отладки:

- **Пустые доски** — почти всегда рассинхрон порядка: `answers` пришли не в том
  порядке блоков, что зарегистрированы доски (например, снапшот отсортирован иначе,
  чем реальный порядок монтирования, или у блока нет доски, но есть документ-ответ —
  всё после него сдвигается).
- **Рисунок «залипает»/перетирается** — сработал `applyAnswer` повторно; это
  предотвращается `applied` WeakSet, но новый массив `answers` (новый прогон
  `beginLesson`) сбрасывает реестр только вместе с ремонтом `ConstructorLesson`.
- **Высота не встала** — доска монтировалась позже: сработают повторные
  `applyLessonHeights` через тики и `registerWhiteboard`-обёртка с `applyHeights`.

---

## 6. Модель урока для рендера (`lessonModel`)

`LearnProcessor` не рендерит блоки сам — он строит `LessonModel` из снапшота и отдаёт
его в `ConstructorLesson`.

- `snapshot` приходит в `LearnSnapshotResponse` (`useLearnApi.ts:37-41`):
  `{ learn_id, lesson_snapshot, snapshot_data }`.
- `parseSnapshot` (`479-489`) терпит как объект, так и JSON-строку (если на бэке
  `json_decode` не удался).
- `withStorageOrigin` (`493-512`) рекурсивно переводит относительные `/storage/...`
  на origin бэкенда (SPA живёт на другом хосте) — `storageOrigin` (`50-57`).
- `toBlockModel` (`514-534`) превращает `LearnSnapshotBlock` в `LessonBlockModel`:
  `localId = crypto.randomUUID()` (стабилен на время жизни `lessonModel`; **задаёт
  идентичность блока реестру**), `blockTypeCode = code`, `isTest = is_proc || есть test/testLabel`.
- `lessonModel` (`536-557`) сортирует `blocks` по `order` и мапит их. **Порядок после
  сортировки — это и есть порядок, в котором монтируются блоки и, значит, порядок
  реестра досок** (`registerBlock`).
- `lessonTypes` (`561`) — справочник типов для человекочитаемого названия/цвета.

---

## 7. Сохранение

Два режима: тихое сохранение после штриха и явное (кнопкой), плюс отправка на проверку.

### 7.1 Сбор данных из досок

Общий помощник — «доски спрашиваем напрямую через `lessonRef`», в порядке блоков:

- `withAnswerSizes(docs)` (`273-284`): добавляет к каждому документу `answer_size`
  (`getWhiteboardAnswerSizes()[i]`) и `margin_size` (`getWhiteboardMarginSizes()[i]`).
- `currentWhiteboardHeights(docs)` (`291-300`): берёт `getWhiteboardHeights()[i]`;
  если ≤ 0 / нет доски — фолбэчит на `lessonHeights[i]` / `heightOf(doc)`.
- `currentWhiteboardWidths(docs)` (`306-313`): аналогично для ширины (`getWhiteboardWidths`).
- Штрихи: `lessonRef.value.getWhiteboardStrokes()` (`Lesson.vue:84-86`) =
  `getWhiteboards().map(wb => wb.getStrokes())` — **документ одной доски на элемент,
  в том же порядке**, что и `answers` при загрузке (round-trip сохраняется).

### 7.2 Тихая запись (`saveSilently`, `574-596`)

- Триггер: `@whiteboard-stroke-complete` → `save(true)`.
- `getWhiteboardStrokes` → `withAnswerSizes` → heights/widths → `learnApi.saveLearn(learnId, ..., true, ...)`.
- `silent = true` — `saveLearn` пишет **только в IndexedDB** (`updateLearnAnswers`),
  на сервер не ходит (`useLearnApi.ts:259-286`).
- Индикатор в кнопке «Сохранить» (`silentPending`) держится ≥ `SILENT_INDICATOR_MS = 100` мс.
- Дополнительно `getWhiteboardStrokes` есть поле: после `loadStrokes` первый же
  `emit('stroke-end')` не эмитит завершение штриха — тихая запись не зацикливается.

### 7.3 Явное сохранение (`save(false)`, `602-641`)

- Поднимает прелоадер «идет сохранение урока», собирает те же данные и шлёт
  `PATCH /learn/save` (через `saveLearn` с `silent = false`).
- Ошибка → тост «Не удалось сохранить урок»; шаг держится ≥ 1 с.

### 7.4 Отправка на проверку (`submitForReview`, `650-688`)

- `POST /learns/{learn}/done` (`markDone`) с тем же телом (штрихи + размеры + высоты/ширины).
- Успех → тост success, запись удаляется из кэша (`deleteLearn`).
- Ошибка → тост error, локальный кэш не трогается.

Общая логика сериализации тела — `answersPayload` (`useLearnApi.ts:292-306`):
на каждый документ навешиваются `whiteboard_height` и `whiteboard_width` (значения из
массивов приоритетнее, не затираются `null`-ом).

---

## 8. Прелоадер и фразы

- `v-stedam-loading="{ value: loading, action: loadingAction, statusText: loadingStatus }"`
  (`LearnProcessor.vue:716`) — директива оверлея.
- `setStage(action)` (`115-118`) поднимает `loading` с подписью шага.
- `startPhrases` (`155-172`) крутит `loadingPhrases` каждые `PHRASE_MS = 100` мс;
  последняя фраза отдаётся отдельно на `FINAL_PHRASE_MS = 350` мс перед снятием.
- Обязательный тик между сменой подписи и `value` (`tick()`, `126-128`): иначе в
  оверлее остаётся старый текст (директива не видит `value=false→true` в одном патче).

---

## 9. Ключевые инварианты (шпаргалка)

1. **`answers[i]` ↔ `getWhiteboards()[i]`** — матчинг только по индексу; порядок =
   порядок блоков, отсортированных по `order` в `lessonModel`.
2. **Один документ на доску**, полная замена через `loadStrokes`, не слияние.
3. **`applied` (WeakSet)** — защита от повторной заливки, чтобы не стереть рисунок ученика.
4. **Порядок прихода не важен**: `setAnswers` и `registerWhiteboard` оба дёргают
   `applyAnswer`.
5. **Геометрия** (высота/поля/зона ответа) ставится программно, **без эмита** `resize`/
   `marginSizeChange`, чтобы не запускать тихую запись как «жест пользователя».
6. **Высоты** — единственный источник истины в `answers[i].whiteboard_height`
   (и в `lessonHeights` как кэш); ширины нужны только на сохранении.
7. **Tipy «мягкие»**: недоступная IndexedDB не ломает прохождение, а лишь теряет кэш.
