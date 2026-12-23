<script setup lang="ts">
const title = 'Дневник'
const description = 'Stedam - Дневник'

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
    title="Дневник"
    icon="i-lucide-calendar-days"
    description="Раздел «Дневник» находится в разработке и скоро будет доступен."
  />
</template>
