<script setup lang="ts">
const slug = ref('privacy')
</script>

<template>
  <UContainer class="py-12 md:py-16">
    <div class="max-w-3xl mx-auto">
      <UPageCard
        variant="subtle"
        class="p-8 md:p-12"
      >
        <DocumentsDocument v-model="slug" />
      </UPageCard>
    </div>
  </UContainer>
</template>
