<script setup lang="ts">
const { publicRoles, setActiveRole, getActiveRole } = useActiveRole()
const router = useRouter()
const currentActiveRole = ref(getActiveRole())
const roleLinks = computed(() => publicRoles.value)

function handleRoleClick(roleName: string) {
  if (roleName === currentActiveRole.value) return
  setActiveRole(roleName)
  // Принудительный переход на главную с полной перезагрузкой,
  // чтобы сбросить всё состояние и применить новую роль
  window.location.assign(router.resolve('/').href)
}
</script>

<template>
  <UCard
    v-if="roleLinks.length > 1"
    variant="subtle"
    :ui="{ root: 'bg-transparent ring-0' }"
  >
    <template #header>
      <div class="flex items-center gap-3">
        <UIcon
          name="i-lucide-users-round"
          class="w-6 h-6 text-primary"
        />
        <div>
          <h3 class="font-semibold text-highlighted">
            Публичные роли
          </h3>
          <p class="text-sm text-muted">
            Выберите роль, под которой хотите работать
          </p>
        </div>
      </div>
    </template>

    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="role in roleLinks"
        :key="role.name"
        type="button"
        :color="currentActiveRole === role.name ? 'primary' : 'neutral'"
        :variant="currentActiveRole === role.name ? 'solid' : 'soft'"
        :class="currentActiveRole === role.name ? 'cursor-default' : 'cursor-pointer'"
        @click="handleRoleClick(role.name)"
      >
        {{ role.label }}
      </UButton>
    </div>
  </UCard>
</template>
