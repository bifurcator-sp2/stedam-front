<script setup lang="ts">
defineOptions({ name: 'LearnGradePage' })

const route = useRoute()

const id = computed<string>(() => String(route.params.id ?? ''))

const title = 'Проверка работы ученика'
const description = 'Stedam Проверка работы ученика'

definePageMeta({
  layout: 'main',
  title: title,   // 👈 meta.title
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
  <EducationGradeProcessor :id="id" />
</template>
