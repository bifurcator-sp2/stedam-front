<script setup lang="ts">
const title = 'Я - родитель'
const description = 'Stedam - Родительский кабинет'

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
    title="Родительский кабинет"
    icon="i-lucide-users"
    description="Раздел для родителей находится в разработке и скоро будет доступен."
  />
</template>
