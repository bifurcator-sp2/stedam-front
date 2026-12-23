import {
  FACE_MATCH_MARGIN,
  FACE_MATCH_THRESHOLD,
  cosineSimilarity
} from '~/utils/faceEmbedding'

// Локальная база людей, которые входили на этом устройстве с камерой.
// Хранится только в IndexedDB: email + имя + эмбеддинги, без фото и видео.
// Один профиль может быть привязан к нескольким аккаунтам одного человека.

export interface FaceAccount {
  email: string
  name: string
  lastLoginAt: number
}

export interface FaceProfile {
  id: string
  embeddings: number[][]
  accounts: FaceAccount[]
  createdAt: number
  updatedAt: number
}

export interface FaceMatch {
  profile: FaceProfile
  similarity: number
}

export interface LinkFaceAccountInput {
  email: string
  name?: string | null
  embedding?: number[] | null
  matchedProfileId?: string | null
}

const DB_NAME = 'stedam-face'
const DB_VERSION = 1
const STORE = 'profiles'
// Сколько эталонных векторов держим на человека (разные ракурсы/очки).
const MAX_EMBEDDINGS = 3
// Если новый вектор почти совпадает с уже сохранённым — не дублируем его.
const EMBEDDING_DUPLICATE_SIMILARITY = 0.9

const profiles = ref<FaceProfile[]>([])
let loaded = false
let dbPromise: Promise<IDBDatabase> | null = null

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `face_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть IndexedDB'))
    request.onblocked = () => reject(new Error('IndexedDB заблокирована'))
  })

  dbPromise = promise
  promise.catch(() => {
    if (dbPromise === promise) dbPromise = null
  })

  return promise
}

function readProfiles(): Promise<FaceProfile[]> {
  return openDb().then(db => new Promise<FaceProfile[]>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readonly')
    const request = transaction.objectStore(STORE).getAll()
    request.onsuccess = () => resolve((request.result ?? []) as FaceProfile[])
    request.onerror = () => reject(request.error ?? new Error('Не удалось прочитать профили лиц'))
  }))
}

function writeProfile(profile: FaceProfile): Promise<void> {
  return openDb().then(db => new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    transaction.objectStore(STORE).put(profile)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Не удалось сохранить профиль лица'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Сохранение профиля лица отменено'))
  }))
}

export function useFaceProfiles() {
  async function loadProfiles(force = false): Promise<FaceProfile[]> {
    if (loaded && !force) return profiles.value
    profiles.value = await readProfiles()
    loaded = true
    return profiles.value
  }

  /**
   * Ищем ближайший профиль по косинусному сходству. Если лучший результат
   * ниже порога или слишком близок ко второму — считаем, что не узнали.
   */
  async function matchProfile(embedding: number[]): Promise<FaceMatch | null> {
    const all = await loadProfiles()
    const scored: FaceMatch[] = []

    for (const profile of all) {
      let best = -1
      for (const stored of profile.embeddings) {
        const similarity = cosineSimilarity(stored, embedding)
        if (similarity > best) best = similarity
      }
      if (best >= 0) scored.push({ profile, similarity: best })
    }

    scored.sort((left, right) => right.similarity - left.similarity)

    const best = scored[0]
    if (!best || best.similarity < FACE_MATCH_THRESHOLD) return null

    const second = scored[1]
    if (second && best.similarity - second.similarity < FACE_MATCH_MARGIN) return null

    return best
  }

  /**
   * Привязываем аккаунт к профилю лица после успешного входа.
   * - если лицо уже узнано — добавляем аккаунт к этому профилю;
   * - если аккаунт уже принадлежит другому профилю — не сливаем людей;
   * - если лицо новое — создаём профиль.
   */
  async function linkAccount(input: LinkFaceAccountInput): Promise<void> {
    const email = input.email.trim().toLowerCase()
    if (!email.includes('@')) return

    const all = await loadProfiles(true)
    const now = Date.now()
    const name = input.name?.trim() || email.split('@')[0] || email

    const owner = all.find(profile => profile.accounts.some(account => account.email === email))
    const matched = input.matchedProfileId
      ? all.find(profile => profile.id === input.matchedProfileId) ?? null
      : null

    const conflict = Boolean(matched && owner && owner.id !== matched.id)
    let target = matched ?? owner ?? null
    if (conflict && owner) {
      // Аккаунт уже привязан к другому человеку — оставляем как было
      // и не подмешиваем чужой эмбеддинг.
      target = owner
    }

    if (!target) {
      target = {
        id: createId(),
        embeddings: [],
        accounts: [],
        createdAt: now,
        updatedAt: now
      }
      all.push(target)
    }

    const account = target.accounts.find(item => item.email === email)
    if (account) {
      account.name = name
      account.lastLoginAt = now
    } else {
      target.accounts.push({ email, name, lastLoginAt: now })
    }

    if (input.embedding && input.embedding.length && !conflict) {
      const duplicate = target.embeddings.some(
        vector => cosineSimilarity(vector, input.embedding!) >= EMBEDDING_DUPLICATE_SIMILARITY
      )
      if (!duplicate) {
        target.embeddings.push(input.embedding)
        while (target.embeddings.length > MAX_EMBEDDINGS) target.embeddings.shift()
      }
    }

    target.updatedAt = now
    await writeProfile(target)
    loaded = false
  }

  return { profiles, loadProfiles, matchProfile, linkAccount }
}
