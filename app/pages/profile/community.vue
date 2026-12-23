<script setup lang="ts">

const title = 'Сообщество'
const description = 'Stedam Сообщество'

definePageMeta({
  layout: 'main',
  title: title,   // 👈 meta.title
  alias: ['/community']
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
<CabinetCommunity />
</template>
