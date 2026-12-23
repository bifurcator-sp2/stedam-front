<script setup lang="ts">
const title = 'Учебная нагрузка'
const description = 'Stedam - Учебная нагрузка'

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
<DomainsIndexTeacher />
</template>
