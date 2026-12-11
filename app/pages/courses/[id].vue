<!-- app/pages/courses/[id].vue -->
<script setup lang="ts">
import { computed } from 'vue'

const title = 'Курс'
const description = 'Stedam — страница курса'

definePageMeta({
  layout: 'main',
  title,
})

useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png',
})

// ==================== ID из URL ====================

const route = useRoute()

const courseId = computed<number | null>(() => {
  const raw = route.params.id
  const v = Array.isArray(raw) ? raw[0] : raw
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
})

if (courseId.value === null) {
  throw createError({ statusCode: 404, statusMessage: 'Курс не найден' })
}
</script>

<template>
  <div class="flex flex-col gap-6 p-6 max-w-5xl mx-auto w-full">
    <UButton
      icon="i-lucide-arrow-left"
      to="/courses"
      color="neutral"
      variant="ghost"
      size="sm"
      class="self-start"
    >
      Мои курсы
    </UButton>

    <EducationStudentCourse
      v-if="courseId !== null"
      :course-id="courseId"
    />
  </div>
</template>
