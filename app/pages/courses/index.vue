<script setup lang="ts">
import type { CourseListItem } from '~/types/course'

const title = 'Мои курсы'
const description = 'Stedam Мои курсы'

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

// ==================== Переход на страницу курса ====================

const router = useRouter()

function onCoursePressed(course: CourseListItem) {
  router.push({ path: `/courses/${course.id}` })
}
</script>

<template>
<EducationStudentCoursesList @course-pressed="onCoursePressed" />
</template>
