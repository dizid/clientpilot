<!-- Small drawing per pricing plan: sprout (Free), sun (Pro), heart (Lifetime). Decorative only. -->
<script setup lang="ts">
defineProps<{ plan: 'free' | 'pro' | 'lifetime' }>()
</script>

<template>
  <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <circle cx="32" cy="32" r="31" fill="#fde7c8" />
    <g v-if="plan === 'free'">
      <path d="M32 48V30" stroke="#047857" stroke-width="4" stroke-linecap="round" />
      <path d="M32 38c-13 1-17-8-17-13 11-1 17 5 17 13zM32 32c12 0 17-8 17-15-11-1-18 5-17 15z" fill="#34a879" />
      <path d="M20 48h24" stroke="#a8603a" stroke-width="4" stroke-linecap="round" />
    </g>
    <g v-else-if="plan === 'pro'">
      <circle cx="32" cy="32" r="11" fill="#f59e0b" />
      <path d="M32 11v6M32 47v6M11 32h6M47 32h6M17 17l4 4M43 43l4 4M47 17l-4 4M21 43l-4 4" stroke="#e8743b" stroke-width="4" stroke-linecap="round" />
    </g>
    <path v-else d="M32 49C19 40 14 34 14 27a9.500 9.500 0 0118-4 9.500 9.500 0 0118 4c0 7-5 13-18 22z" fill="#e5567a" />
  </svg>
</template>
