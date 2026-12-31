// https://nuxt.com/docs/api/configuration/nuxt-config
import { resolve } from 'node:path'
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/image',
    '@nuxt/ui',
    '@nuxt/content',
    '@vueuse/nuxt',
    'nuxt-og-image',
    'nuxt-auth-sanctum',
    '@nuxtjs/i18n',
    '@nuxt/icon',
    '@xiaobailong/web-update-notice-plugin/nuxt',
  ],

  // Шрифты раздаём локально из public/fonts (@font-face в app/assets/css/main.css).
  // Отключаем @nuxt/fonts, который @nuxt/ui подключает автоматически: иначе
  // сборка ходит за метаданными в Google Fonts и Fontshare.
  ui: {
    fonts: false,
  },

  // ⚠️ Приложение собирается как SPA (`ssr: false`) со статическим пресетом,
  // т.е. серверного эндпоинта `/api/_nuxt_icon` в production нет и иконки
  // тянутся в рантайме напрямую с https://api.iconify.design.
  // Без доступа в интернет (или при COEP) они просто не отрисовываются —
  // поэтому все иконки приложения должны быть вшиты в клиентский бандл.
  icon: {
    mode: 'svg',
    // Нужен только для резолва коллекций (`i-lucide-*` → `lucide:*`) в appConfig.
    serverBundle: {
      collections: ['lucide'],
    },
    clientBundle: {
      // Собираем иконки из исходников (vue/ts/md/...), а не из сети.
      scan: {
        globInclude: ['**/*.{vue,jsx,tsx,ts,js,mjs,md,mdc,mdx,yml,yaml}'],
      },
      // Явный список иконок меню — страховка на случай, если сканер
      // не увидит динамически собранные имена. Формат строго `prefix:name`
      // (не `i-lucide-*`, иначе сборка падает с "Invalid icon").
      icons: [
        'lucide:circle-user',
        'lucide:send',
        'lucide:bell-ring',
        'lucide:users-round',
        'lucide:cookie',
        'lucide:blocks',
        'lucide:notebook-pen',
        'lucide:graduation-cap',
        'lucide:calendar-days',
        'lucide:trophy',
        'lucide:sparkles',
        'lucide:file-check-2',
        'lucide:calendar-check',
        'lucide:chart-line',
        'lucide:bot',
        'lucide:library',
        'lucide:presentation',
        'lucide:clipboard-check',
        'lucide:users',
        'lucide:book-open',
        'lucide:life-buoy',
        'lucide:settings',
        'lucide:log-out',
      ],
      sizeLimitKb: 512,
    },
  },

  runtimeConfig: {
    public: {
      apiBase: '/api',
    },
  },

  devtools: {
    enabled: true
  },

  css: [
    '~/assets/css/main.css',
    'katex/dist/katex.min.css',
    'cropperjs/dist/cropper.css'
  ],
  experimental: {
    emitRouteChunkError: 'automatic-immediate'
  },
  content: {
    experimental: {
      sqliteConnector: 'native',
    }
  },

  compatibilityDate: '2026-06-30',

  app: {
    baseURL: '/app/',
    head: {
      link: [
        { rel: 'stylesheet', href: '/_tokens.css' }
      ],
    },
  },
  webUpdateNotice: {
    checkInterval: 5 * 60 * 1000, // Проверять каждые 5 минут
    base: '/app/', // ❗ Важно: путь, по которому доступно приложение
    autoRefresh: false, // Автоматически перезагружать страницу
    showButtons: true, // Показывать кнопки "Позже" и "Обновить"
    text: {
      title: 'Доступно обновление',
      desc: 'Вышла новая версия приложения. Пожалуйста, обновите страницу.',
      cancel: 'Позже',
      confirm: 'Обновить сейчас',
    },
  },

  vite: {
    // ★ ДОБАВЛЕНО: Заголовки для SharedArrayBuffer в dev-режиме (нужно для ONNX)
    server: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      }
    },
    build: {
      target: ['es2022'],
    },
    define: {
      __VUE_PROD_DEVTOOLS__: 'true'
    },
    $client: { // Важно: настройки для клиентского бандла
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: false, // Отключает разделение на чанки
          },
        },
      },
    },
  },

  ssr: false,
  spaLoadingTemplate: resolve(__dirname, 'app/spa-loading-template.html'),

  nitro: {
    debug: true,
    preset: 'static',
    output: {
      publicDir: '/home/stedam/public/app',
    },
    prerender: {
      routes: [],
      crawlLinks: false
    },
    minify: true,
    // ★ Заголовки для SharedArrayBuffer в production (уже были у вас)
    routeRules: {
      // Service Worker для Web Push. Приложение собирается под baseURL '/app/'
      // (static publicDir = /home/stedam/public/app), поэтому public/sw.js
      // доступен по '/app/sw.js' — регистрируем его со scope '/app/'.
      '/app/sw.js': {
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Service-Worker-Allowed': '/app/',
          'Cache-Control': 'no-cache',
        },
      },
      '/**': {
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
        },
      },
    },
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  },

  ogImage: {
    zeroRuntime: true
  },

  sanctum: {
    baseUrl: '/',
    mode: 'cookie',
    endpoints: {
      csrf: '/sanctum/csrf-cookie',
      login: '/api/login',
      logout: '/api/logout',
      user: '/api/user',
      register: '/api/register',
      forgotPassword: '/api/forgot-password',
      resetPassword: '/api/reset-password',
    },
    globalMiddleware: {
      enabled: true,
      prepend: false,
      allow404WithoutAuth: true,
    },

    redirect: {
      onLogin: '/',
      onLogout: '/login',
      onAuthOnly: '/login',
      onGuestOnly: '/',
      // После входа всегда ведём на корень проекта, даже если до этого
      // пользователь открывал защищённую страницу.
      keepRequestedRoute: false,
    },
    client: {
      initialRequest: true,
    },
  },

  i18n: {
    locales: [
      { code: 'en', name: 'English', file: 'en.json' },
      { code: 'ru', name: 'Русский', file: 'ru.json' }
    ],
    defaultLocale: 'ru',
    strategy: 'no_prefix',
    lazy: true,
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: 'i18n_redirected',
      redirectOn: 'root',
    }
  },
})
