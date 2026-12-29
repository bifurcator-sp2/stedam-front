<script setup lang="ts">
const { t } = useI18n()

definePageMeta({
  layout: 'main'
})

const title = computed(() => t('privacy.title'))
const description = computed(() => t('privacy.description'))

useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png'
})
</script>

<template>
  <CabinetPrivacyContent />
</template>
