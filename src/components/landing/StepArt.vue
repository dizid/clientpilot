<!-- Small drawings for the three "how it works" steps. Decorative only. -->
<script setup lang="ts">
defineProps<{ step: string }>()
</script>

<template>
  <svg viewBox="0 0 96 96" aria-hidden="true" focusable="false">
    <circle cx="48" cy="48" r="46" fill="#fde7c8" />
    <!-- 1: your work (folder with a heart) -->
    <g v-if="step === '1'">
      <path d="M20 32a6 6 0 016-6h14l7 8h23a6 6 0 016 6v26a6 6 0 01-6 6H26a6 6 0 01-6-6z" fill="#e8743b" />
      <path d="M48 62c-9-6-12-9-12-13a6 6 0 0112-2 6 6 0 0112 2c0 4-3 7-12 13z" fill="#fffdf9" />
    </g>
    <!-- 2: drafts written (page with sparkles) -->
    <g v-else-if="step === '2'">
      <rect x="27" y="22" width="38" height="52" rx="6" fill="#fffdf9" stroke="#3a261d" stroke-width="3" />
      <path d="M35 36h22M35 46h22M35 56h13" stroke="#dcbd98" stroke-width="4" stroke-linecap="round" />
      <path d="M70 52l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM69 17l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#f59e0b" />
    </g>
    <!-- 3: you send it (paper plane) -->
    <g v-else>
      <path d="M20 44l56-22-18 54-12-20z" fill="#fffdf9" stroke="#3a261d" stroke-width="3" stroke-linejoin="round" />
      <path d="M46 56l30-34" stroke="#3a261d" stroke-width="3" />
      <path d="M22 68c6-2 11-5 14-9M26 78c8-2 14-6 18-11" fill="none" stroke="#c2410c" stroke-width="3" stroke-linecap="round" />
    </g>
  </svg>
</template>
