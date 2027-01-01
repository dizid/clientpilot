<script setup lang="ts">
// ClientPilot box in blog posts: start free (sign in, then setup) or see the prices.
// Shown at the end of every post and halfway through long ones (T-1092).
import { track } from '@/lib/analytics'

const props = defineProps<{ slug: string; placement: 'mid' | 'end' }>()

function trackClick(target: 'start_free' | 'pricing' | 'demo') {
  track('cta_click', { source: `blog_${props.slug}`, placement: props.placement, target })
}
</script>

<template>
  <!-- Same box style as Sources and Related guides in BlogPostView -->
  <aside aria-label="About ClientPilot" class="bg-surface border border-border rounded-2xl p-6" :data-blog-cta="placement">
    <p class="text-text mb-4">
      ClientPilot writes your LinkedIn posts, outreach emails and platform profiles from your own profile.
      1 free generation, no card needed.
    </p>
    <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
      <router-link
        to="/login"
        class="inline-block px-5 py-3 text-sm font-semibold bg-brand hover:bg-brand-dark text-white rounded-lg no-underline transition"
        @click="trackClick('start_free')"
      >Start free</router-link>
      <!-- Plain links: a full page load lets the browser scroll to the landing page section -->
      <a
        href="/#demo"
        class="inline-block py-2 text-sm text-brand-light hover:text-brand underline underline-offset-2"
        @click="trackClick('demo')"
      >See it in action</a>
      <a
        href="/#pricing"
        class="inline-block py-2 text-sm text-brand-light hover:text-brand underline underline-offset-2"
        @click="trackClick('pricing')"
      >Pro $9/mo or $69 lifetime</a>
    </div>
  </aside>
</template>
