<script setup lang="ts">
const title = 'Режим песочницы'
const description = 'Stedam - Режим песочницы'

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
  <DomainsSandbox />
</template>

<style scoped>

</style>
