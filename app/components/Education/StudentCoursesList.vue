<script setup lang="ts">
import type { CoursePlanItem } from '~/types/course'

const emit = defineEmits<{
  (e: 'course-pressed', course: CoursePlanItem): void
}>()
</script>

<template>
  <EducationStudentCoursesSearch @course-pressed="emit('course-pressed', $event)" />
</template>
