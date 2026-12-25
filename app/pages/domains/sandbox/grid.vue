<script setup lang="ts">
import GridEditor from '~/components/Domains/GridEditor.vue'

const title = 'Сетка расписания — песочница'
const description = 'Stedam - Редактирование сетки расписания в песочнице'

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
  <GridEditor sandbox />
</template>
