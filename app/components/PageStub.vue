<script setup lang="ts">
/**
 * Универсальная страница-заглушка для ещё не реализованных разделов.
 */
const props = defineProps<{
  title: string
  description?: string
  icon?: string
}>()
</script>

<template>
  <UContainer>
    <div class="py-8 flex justify-center">
      <UCard class="w-full max-w-2xl">
        <div class="flex flex-col items-center gap-4 py-10 text-center">
          <div class="flex items-center justify-center size-14 rounded-full bg-primary/10 text-primary">
            <UIcon
              :name="props.icon ?? 'i-lucide-construction'"
              class="size-7"
            />
          </div>

          <div class="space-y-1">
            <h2 class="text-xl font-semibold text-highlighted">
              {{ props.title }}
            </h2>
            <p class="text-sm text-muted">
              {{ props.description ?? 'Раздел находится в разработке и скоро будет доступен.' }}
            </p>
          </div>

          <UBadge
            color="primary"
            variant="subtle"
          >
            Скоро
          </UBadge>
        </div>
      </UCard>
    </div>
  </UContainer>
</template>
