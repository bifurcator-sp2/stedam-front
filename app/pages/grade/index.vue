<script setup lang="ts">
defineOptions({ name: 'LearnGradeListPage' })

const title = 'Работы учеников'
const description = 'Stedam Работы учеников'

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
<EducationLearnGradesSearch />
</template>
