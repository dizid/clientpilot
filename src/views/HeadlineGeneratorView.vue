<script setup lang="ts">
// Public free tool (T-1280): headline and bio ideas, no login. Runs entirely in the
// browser (src/lib/headline-bio.ts); prerendered by scripts/prerender.mjs.
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import LegalFooter from '@/components/LegalFooter.vue'
import { bios, headlines, HEADLINE_LIMIT, type Bio, type ProfileInput } from '@/lib/headline-bio'
import { track } from '@/lib/analytics'

const PER_PAGE = 5

const form = reactive<ProfileInput>({ role: '', skills: '', audience: '', outcome: '', years: '', tone: 'friendly' })
const allHeadlines = ref<string[]>([])
const bioList = ref<Bio[]>([])
const offset = ref(0)
const error = ref('')
const copied = ref('')
const resultsHeading = ref<HTMLElement | null>(null)

const shown = computed(() => {
  const list = allHeadlines.value
  return Array.from({ length: Math.min(PER_PAGE, list.length) }, (_, i) => list[(offset.value + i) % list.length]!)
})

const TONES = [
  { value: 'friendly', label: 'Warm and friendly' },
  { value: 'direct', label: 'Short and direct' },
  { value: 'playful', label: 'A bit playful' },
] as const

async function generate() {
  error.value = ''
  allHeadlines.value = headlines(form)
  bioList.value = bios(form)
  offset.value = 0
  if (!allHeadlines.value.length) {
    error.value = 'Tell us what you do first, for example "React developer".'
    document.getElementById('hg-role')?.focus()
    return
  }
  // Only that the tool was used, never what was typed
  track('tool_generate', { tool: 'headline_bio', tone: form.tone })
  await nextTick()
  resultsHeading.value?.focus({ preventScroll: true })
  resultsHeading.value?.scrollIntoView({ block: 'start' })
}

function moreIdeas() {
  offset.value = (offset.value + PER_PAGE) % allHeadlines.value.length
}

async function copy(text: string, key: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = key
    setTimeout(() => { if (copied.value === key) copied.value = '' }, 2000)
    track('tool_copy', { tool: 'headline_bio' })
  } catch {
    error.value = "Your browser didn't allow copying. Select the text and copy it yourself."
  }
}

function trackCta(source: string) {
  track('cta_click', { source })
}

onMounted(() => {
  document.title = 'Free headline and bio generator | ClientPilot'
})
</script>

<template>
  <main class="min-h-screen bg-bg text-text">
    <div class="max-w-2xl mx-auto px-4 py-8 md:py-14">
      <a href="/" class="inline-block py-1 -my-1 text-sm text-brand-light hover:text-brand no-underline">&larr; ClientPilot</a>

      <h1 class="text-3xl md:text-4xl font-bold mt-4 mb-3 leading-tight">
        Free headline and bio generator <span aria-hidden="true">👋</span>
      </h1>
      <p class="text-text-2 leading-relaxed mb-2">
        For freelancers who find it hard to write about themselves. Enter a few details and get headline
        ideas plus three bios you can edit and paste.
      </p>
      <p class="text-sm text-accent-light mb-8">
        Free, no account. It uses writing templates (not AI), and what you type stays in your browser.
      </p>

      <form class="bg-surface border border-border rounded-2xl p-5 md:p-6 space-y-4" novalidate @submit.prevent="generate">
        <div>
          <label for="hg-role" class="block text-sm font-medium mb-1">What do you do?</label>
          <input id="hg-role" v-model="form.role" type="text" maxlength="60" autocomplete="organization-title" placeholder="React developer"
            :aria-invalid="!!error && !form.role.trim()" aria-describedby="hg-error" class="field" />
        </div>
        <div>
          <label for="hg-skills" class="block text-sm font-medium mb-1">Main skills <span class="text-text-3">(comma separated)</span></label>
          <input id="hg-skills" v-model="form.skills" type="text" maxlength="120" placeholder="React, TypeScript, Node.js" class="field" />
        </div>
        <div>
          <label for="hg-audience" class="block text-sm font-medium mb-1">Who do you help? <span class="text-text-3">(optional)</span></label>
          <input id="hg-audience" v-model="form.audience" type="text" maxlength="60" placeholder="SaaS startups" class="field" />
        </div>
        <div>
          <label for="hg-outcome" class="block text-sm font-medium mb-1">How do you help them? <span class="text-text-3">(optional)</span></label>
          <input id="hg-outcome" v-model="form.outcome" type="text" maxlength="80" placeholder="ship features faster" class="field" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="min-w-0">
            <label for="hg-years" class="block text-sm font-medium mb-1">Years of experience <span class="text-text-3">(optional)</span></label>
            <input id="hg-years" v-model="form.years" type="text" inputmode="numeric" maxlength="2" placeholder="5" class="field" />
          </div>
          <div class="min-w-0">
            <label for="hg-tone" class="block text-sm font-medium mb-1">Tone</label>
            <select id="hg-tone" v-model="form.tone" class="field">
              <option v-for="tone in TONES" :key="tone.value" :value="tone.value">{{ tone.label }}</option>
            </select>
          </div>
        </div>
        <p id="hg-error" role="alert" class="text-sm text-accent-light empty:hidden">{{ error }}</p>
        <button type="submit" class="w-full py-3 text-sm font-bold bg-brand hover:bg-brand-dark text-white rounded-lg cursor-pointer border-0 transition">
          Write my headlines and bios
        </button>
      </form>

      <p class="sr-only" role="status">{{ copied ? 'Copied' : '' }}</p>

      <section v-if="shown.length" class="mt-10" aria-labelledby="hg-results">
        <h2 id="hg-results" ref="resultsHeading" tabindex="-1" class="text-2xl font-bold mb-1 focus:outline-none">Here are your ideas ✨</h2>
        <p class="text-sm text-text-3 mb-5">Pick what sounds like you and change a word or two.</p>

        <h3 class="text-lg font-semibold mb-3">Headlines</h3>
        <ul class="space-y-3 list-none p-0 m-0">
          <li v-for="(line, i) in shown" :key="line" class="bg-surface border border-border rounded-xl p-4 flex items-start gap-3">
            <div class="min-w-0 flex-1">
              <p class="m-0 break-words">{{ line }}</p>
              <p class="text-xs text-text-3 mt-1 mb-0">{{ line.length }} / {{ HEADLINE_LIMIT }} characters</p>
            </div>
            <button type="button" class="copy" :aria-label="`Copy headline ${i + 1}`" @click="copy(line, `h${i}`)">
              {{ copied === `h${i}` ? 'Copied ✓' : 'Copy' }}
            </button>
          </li>
        </ul>
        <button v-if="allHeadlines.length > PER_PAGE" type="button" class="copy mt-3" @click="moreIdeas">Show different headlines</button>

        <h3 class="text-lg font-semibold mt-8 mb-3">Bios</h3>
        <div class="space-y-3">
          <div v-for="(bio, i) in bioList" :key="bio.label" class="bg-surface border border-border rounded-xl p-4">
            <div class="flex items-center justify-between gap-3 mb-2">
              <h4 class="text-sm font-semibold m-0">{{ bio.label }}</h4>
              <button type="button" class="copy" :aria-label="`Copy ${bio.label}`" @click="copy(bio.text, `b${i}`)">
                {{ copied === `b${i}` ? 'Copied ✓' : 'Copy' }}
              </button>
            </div>
            <p class="m-0 whitespace-pre-line break-words text-text-2 leading-relaxed">{{ bio.text }}</p>
            <p class="text-xs text-text-3 mt-2 mb-0">{{ bio.text.length }} / {{ bio.limit }} characters</p>
          </div>
        </div>
      </section>

      <aside class="mt-10 rounded-2xl border border-accent/30 bg-accent/10 p-5 md:p-6" aria-labelledby="hg-more">
        <h2 id="hg-more" class="text-xl font-bold mb-2">Want the rest written for you too? 💛</h2>
        <p class="text-text-2 mb-3">
          ClientPilot reads your portfolio, GitHub or CV and writes LinkedIn posts, outreach messages,
          freelance platform profiles and pitches with AI.
        </p>
        <ul class="text-sm text-text-2 space-y-1 pl-5 mb-4">
          <li><strong class="text-text">Free:</strong> this page, plus 1 AI generation with a free account.</li>
          <li><strong class="text-text">Pro, $9/month:</strong> unlimited generations and rewrites with your feedback. Cancel anytime.</li>
          <li><strong class="text-text">Lifetime, $69 one time:</strong> everything in Pro, no monthly fee.</li>
        </ul>
        <div class="flex flex-wrap items-center gap-3">
          <router-link to="/login" class="inline-block px-5 py-3 text-sm font-semibold bg-brand hover:bg-brand-dark text-white rounded-lg no-underline transition" @click="trackCta('headline_tool_free')">Try it free</router-link>
          <router-link to="/upgrade/pro" class="inline-block px-5 py-3 text-sm font-semibold border border-brand-light text-brand-light hover:text-text rounded-lg no-underline transition" @click="trackCta('headline_tool_pro')">Get Pro, $9/mo</router-link>
          <router-link to="/upgrade/lifetime" class="inline-block px-5 py-3 text-sm font-semibold border border-accent/50 text-accent-light hover:text-text rounded-lg no-underline transition" @click="trackCta('headline_tool_lifetime')">Lifetime, $69</router-link>
        </div>
      </aside>

      <LegalFooter />
    </div>
  </main>
</template>

<style scoped>
@reference '../style.css';

/* 16px text: iPhones zoom in on smaller fields */
.field {
  @apply w-full box-border px-3 py-3 text-base bg-bg text-text border border-border-2 rounded-lg focus:border-brand-light;
}
.copy {
  @apply shrink-0 px-3 py-2 text-sm bg-surface-2 hover:bg-surface-3 text-text rounded-lg cursor-pointer border border-border-2;
}
</style>
