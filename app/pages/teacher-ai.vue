<script setup lang="ts">
const title = 'AI преподавателя'
const description = 'Stedam - AI преподавателя'

definePageMeta({
  layout: 'main',
  title
})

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
  <PageStub
    title="AI преподавателя"
    icon="i-lucide-bot"
    description="Раздел «AI преподавателя» находится в разработке и скоро будет доступен."
  />
</template>
