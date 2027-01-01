<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const route = useRoute()
const mobileOpen = ref(false)
const menuToggle = ref<HTMLButtonElement | null>(null)

// Phone menu by keyboard (T-0636): Escape closes it and puts focus back on the menu button.
function closeMenuByKey() {
  if (!mobileOpen.value) return
  mobileOpen.value = false
  menuToggle.value?.focus()
}

// Tab past the menu's last item (Sign out) went on to the workspace tabs that the open menu
// lies over, so focus was hidden under it. Close the menu as soon as focus leaves the top bar.
// relatedTarget is null for taps on plain page text: the menu then stays as it was.
function onNavFocusOut(event: FocusEvent) {
  const next = event.relatedTarget as Node | null
  if (mobileOpen.value && next && !(event.currentTarget as HTMLElement).contains(next)) {
    mobileOpen.value = false
  }
}

// The phone's Back/Forward button closes the menu. Moving between the setup steps
// (/onboarding?step=N, T-0636 round 8) keeps this page, so the menu used to stay open over it.
function closeMenuOnHistory() {
  mobileOpen.value = false
}
onMounted(() => window.addEventListener('popstate', closeMenuOnHistory))
onUnmounted(() => window.removeEventListener('popstate', closeMenuOnHistory))

async function handleLogout() {
  await auth.logout()
  // A full page load, not router.push: it also drops the profile and content still in
  // memory, so the next account on this computer never sees them.
  window.location.assign('/')
}

const navLinks = [
  { to: '/workspace', label: 'Workspace', icon: 'fa-solid fa-th-large' },
  { to: '/generate', label: 'Generate', icon: 'fa-solid fa-wand-magic-sparkles' },
  { to: '/settings', label: 'Settings', icon: 'fa-solid fa-gear' },
]

function isActive(path: string) {
  return route.path === path
}
</script>

<template>
  <nav
    class="fixed top-0 inset-x-0 z-50 border-b border-border bg-bg/90 backdrop-blur-lg"
    @keydown.esc="closeMenuByKey"
    @focusout="onNavFocusOut"
  >
    <div class="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
      <router-link to="/workspace" class="flex items-center gap-2 text-lg font-bold text-text no-underline">
        <i class="fa-solid fa-rocket text-brand-light"></i>
        <span>Client<span class="text-brand-light">Pilot</span></span>
      </router-link>

      <!-- Desktop nav -->
      <div class="hidden md:flex items-center gap-1">
        <router-link
          v-for="link in navLinks"
          :key="link.to"
          :to="link.to"
          class="flex items-center gap-2 px-3 py-2 text-sm rounded-lg no-underline transition"
          :class="isActive(link.to)
            ? 'bg-brand/10 text-brand-light font-medium'
            : 'text-text-2 hover:text-text hover:bg-surface-2'"
        >
          <i :class="link.icon" class="text-xs"></i>
          {{ link.label }}
        </router-link>

        <div class="flex items-center gap-3 ml-4 pl-4 border-l border-border">
          <span v-if="auth.isPro" class="text-xs font-semibold px-2 py-1 rounded-full bg-brand/20 text-brand-light">
            {{ auth.plan === 'lifetime' ? 'LIFETIME' : 'PRO' }}
          </span>
          <span v-else class="text-xs font-semibold px-2 py-1 rounded-full bg-surface-2 text-text-3">FREE</span>

          <img v-if="auth.user?.photoURL" :src="auth.user.photoURL" class="w-8 h-8 rounded-full" alt="" />
          <button @click="handleLogout" class="text-xs text-text-3 hover:text-text cursor-pointer bg-transparent border-0 py-1 -my-1">
            Sign out
          </button>
        </div>
      </div>

      <!-- Mobile toggle: p-2 -m-2 makes the tap area 34x44 px without moving the icon (was 18 px
           wide); aria-expanded tells screen readers whether the menu is open (T-0636) -->
      <button
        ref="menuToggle"
        class="md:hidden text-text bg-transparent border-0 text-xl cursor-pointer p-2 -m-2"
        @click="mobileOpen = !mobileOpen"
        aria-label="Menu"
        :aria-expanded="mobileOpen"
        aria-controls="app-mobile-menu"
      >
        <i :class="mobileOpen ? 'fa-solid fa-xmark' : 'fa-solid fa-bars'"></i>
      </button>
    </div>

    <!-- Mobile menu -->
    <div v-if="mobileOpen" id="app-mobile-menu" class="md:hidden border-t border-border bg-surface p-4 flex flex-col gap-1">
      <router-link
        v-for="link in navLinks"
        :key="link.to"
        :to="link.to"
        class="flex items-center gap-3 px-3 py-2.5 rounded-lg no-underline transition"
        :class="isActive(link.to)
          ? 'bg-brand/10 text-brand-light font-medium'
          : 'text-text-2 hover:bg-surface-2'"
        @click="mobileOpen = false"
      >
        <i :class="link.icon"></i>
        {{ link.label }}
      </router-link>

      <div class="flex items-center justify-between mt-3 pt-3 border-t border-border">
        <div class="flex items-center gap-2">
          <img v-if="auth.user?.photoURL" :src="auth.user.photoURL" class="w-7 h-7 rounded-full" alt="" />
          <span class="text-sm text-text-2">{{ auth.user?.displayName }}</span>
          <span v-if="auth.isPro" class="text-xs font-semibold px-2 py-0.5 rounded-full bg-brand/20 text-brand-light">
            {{ auth.plan === 'lifetime' ? 'LIFETIME' : 'PRO' }}
          </span>
          <span v-else class="text-xs font-semibold px-2 py-0.5 rounded-full bg-surface-2 text-text-3">FREE</span>
        </div>
        <!-- py-1.5 -my-1.5: 28 px tap height, the row doesn't move (T-0636) -->
        <button @click="handleLogout" class="text-xs text-text-3 hover:text-text cursor-pointer bg-transparent border-0 py-1.5 -my-1.5">
          Sign out
        </button>
      </div>
    </div>
  </nav>
</template>
