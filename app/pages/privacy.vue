<script setup lang="ts">
const { t } = useI18n()

definePageMeta({
  layout: 'null',
  // Политика конфиденциальности доступна без авторизации и без ролей
  sanctum: { excluded: true }
})

const title = computed(() => t('privacy.title'))
const description = computed(() => t('privacy.description'))

useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png'
})
</script>

<template>
  <div class="w-full">
    <div class="flex justify-center mb-6">
      <AppLogo alt="Logo" class="w-32 h-32" />
    </div>
    <CabinetPrivacyContent />
  </div>
</template>
