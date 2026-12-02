<!-- app/components/Education/Whiteboard/CommentColorProvider.vue -->
<script setup lang="ts">
import { toRef } from 'vue'

// Провайдит цвет штрихов комментатора ('comment-color') для доски-задания.
// Сам BlockRenderer провайд не умеет (createElementVNode), поэтому цвет идёт
// через эту обёртку с состоянием: test.vue → Whiteboard.inject('comment-color').
const props = withDefaults(defineProps<{
  color?: string | null
}>(), {
  color: null,
})

provide('comment-color', toRef(props, 'color'))
</script>

<template>
  <slot />
</template>
