<script setup lang="ts">
import type { CourseListItem } from '~/types/course'

const emit = defineEmits<{
  (e: 'course-pressed', course: CourseListItem): void
}>()
</script>

<template>
  <EducationStudentCoursesSearch @course-pressed="emit('course-pressed', $event)" />
</template>
