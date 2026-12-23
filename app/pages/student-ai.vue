<script setup lang="ts">
const title = 'AI ученика'
const description = 'Stedam - AI ученика'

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
    title="AI ученика"
    icon="i-lucide-sparkles"
    description="Раздел «AI ученика» находится в разработке и скоро будет доступен."
  />
</template>
