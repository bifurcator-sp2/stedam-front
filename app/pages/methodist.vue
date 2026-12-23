<script setup lang="ts">
const title = 'Я - методист'
const description = 'Stedam - Кабинет методиста'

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
    title="Кабинет методиста"
    icon="i-lucide-book-open"
    description="Раздел для методистов находится в разработке и скоро будет доступен."
  />
</template>
