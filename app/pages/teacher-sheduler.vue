<script setup lang="ts">
const title = 'Журнал'
const description = 'Stedam - Журнал'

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
    title="Журнал"
    icon="i-lucide-calendar-check"
    description="Раздел «Журнал» находится в разработке и скоро будет доступен."
  />
</template>
