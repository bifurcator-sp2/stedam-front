<script setup lang="ts">

const title = 'Уведомления'
const description = 'Stedam Уведомления'

definePageMeta({
  layout: 'main',
  title: title,   // 👈 meta.title
  alias: ['/notifications']
})


useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png',
})


</script>

<template>
  <CabinetMyNotifications />
</template>
