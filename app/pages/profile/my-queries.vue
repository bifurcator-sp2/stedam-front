<script setup lang="ts">

const title = 'Отправить запрос'
const description = 'Stedam Отправить запрос'

definePageMeta({
  layout: 'main',
  title: title,   // 👈 meta.title
  alias: ['/my-queries']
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
<CabinetMyQueries />
</template>
