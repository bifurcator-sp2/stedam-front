<script setup lang="ts">
import type { CoursePlanItem } from '~/types/course'

const title = 'Каталог курсов'
const description = 'Stedam Каталог курсов'

definePageMeta({
  layout: 'main',
  title: title // 👈 meta.title
})

useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png'
})

// ==================== Переход на страницу курса ====================

const router = useRouter()

function onCoursePressed(course: CoursePlanItem) {
  // Экземпляр курса в плане и сам курс различаются: карточка каталога
  // открывает страницу курса по course_id (только для записанных).
  if (!course.is_enrolled) return
  router.push({ path: `/courses/${course.course_id}` })
}
</script>

<template>
  <EducationStudentCoursesList @course-pressed="onCoursePressed" />
</template>
