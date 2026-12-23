<script setup lang="ts">
import CabinetSettings from '../components/Cabinet/Settings.vue'

const title = 'Настройки'
const description = 'Stedam - Настройки'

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
</script>

<template>
  <UContainer>
    <div class="py-8 flex justify-center">
      <div class="w-full max-w-3xl flex flex-col gap-4">
        <CabinetSettings />
      </div>
    </div>
  </UContainer>
</template>
