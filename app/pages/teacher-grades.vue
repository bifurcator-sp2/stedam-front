<script setup lang="ts">
const title = 'Прогресс'
const description = 'Stedam - Прогресс'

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
    title="Прогресс"
    icon="i-lucide-chart-line"
    description="Раздел «Прогресс» находится в разработке и скоро будет доступен."
  />
</template>
