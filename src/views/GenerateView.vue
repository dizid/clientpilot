<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useToastStore } from '@/stores/toast'
import { generateContent, createCheckout, saveTarget, importTarget, apiErrorMessage } from '@/lib/api'
import { track } from '@/lib/analytics'
import { trackBeginCheckout } from '@/lib/checkout-tracking'
import AppNav from '@/components/AppNav.vue'
import { WRITERS } from '@/lib/writers'

const auth = useAuthStore()
const toast = useToastStore()
const router = useRouter()
const route = useRoute()

// Arrived straight from onboarding → show the "first piece" welcome card
const isWelcome = computed(() => route.query.welcome === '1')
// Most directly client-winning type; free users spend their one credit here
const RECOMMENDED_FIRST_TYPE = 'outreach_templates'

// Generation state
// `generating` is now a Set of types (parallel mode) — kept as a plain object
// for Vue reactivity. `generating.value['linkedin_posts'] = true` means it's in flight.
const generating = ref<Record<string, boolean>>({})
const error = ref('')
const completed = ref<string[]>([])
const failed = ref<string[]>([])

// Any type currently generating (used to disable buttons during work)
const anyGenerating = computed(() => Object.keys(generating.value).length > 0)

// Target modal state
const showTargetModal = ref(false)
const pendingAction = ref<'single' | 'all'>('single')
const pendingType = ref('')
const targetNiche = ref('')
const targetPlatform = ref('')
const targetPainPoint = ref('')
const savingTarget = ref(false)
const targetName = ref('')

// Prospect URL → AI fills niche / platform / pain point
const NICHE_OPTIONS = ['SaaS Startups', 'E-commerce', 'Agencies', 'Consulting', 'Enterprise', 'Other']
const prospectUrl = ref('')
const analyzingProspect = ref(false)
const prospectError = ref('')

// The AI niche is free text; show it as an extra option if it isn't one of ours
const nicheOptions = computed(() =>
  targetNiche.value && !NICHE_OPTIONS.includes(targetNiche.value)
    ? [targetNiche.value, ...NICHE_OPTIONS]
    : NICHE_OPTIONS
)

async function analyzeProspect() {
  if (!prospectUrl.value.trim()) return
  analyzingProspect.value = true
  prospectError.value = ''
  track('prospect_import_start')
  try {
    const { data } = await importTarget(prospectUrl.value.trim())
    targetName.value = data.target.name
    targetNiche.value = data.target.niche
    targetPlatform.value = data.target.platform
    targetPainPoint.value = data.target.pain_point
    track('prospect_import_success')
  } catch (e: unknown) {
    const apiError = (e as { response?: { data?: { error?: string } } }).response?.data?.error
    prospectError.value = apiError || 'Could not analyze that website — fill in the fields yourself.'
  } finally {
    analyzingProspect.value = false
  }
}

const contentTypes = [
  { type: 'linkedin_posts', icon: 'fa-brands fa-linkedin', title: 'LinkedIn Posts', time: '~30 sec' },
  { type: 'outreach_templates', icon: 'fa-solid fa-envelope-open-text', title: 'Outreach Templates', time: '~30 sec' },
  { type: 'devto_article', icon: 'fa-brands fa-dev', title: 'Dev.to Article', time: '~45 sec' },
  { type: 'platform_profile', icon: 'fa-solid fa-id-card', title: 'Platform Profiles', time: '~20 sec' },
  { type: 'portfolio_page', icon: 'fa-solid fa-file-code', title: 'Portfolio / Hire Page', time: '~30 sec' },
  { type: 'elevator_pitch', icon: 'fa-solid fa-bullhorn', title: 'Elevator Pitch & Bios', time: '~15 sec' },
]

function getStatus(type: string): 'pending' | 'generating' | 'done' | 'failed' {
  if (completed.value.includes(type)) return 'done'
  if (generating.value[type]) return 'generating'
  if (failed.value.includes(type)) return 'failed'
  return 'pending'
}

// ── Modal triggers ──────────────────────────────────────────────────────────

function startGenerate(type: string) {
  pendingType.value = type
  pendingAction.value = 'single'
  showTargetModal.value = true
}

function startGenerateAll() {
  pendingAction.value = 'all'
  showTargetModal.value = true
}

function closeModal() {
  showTargetModal.value = false
}

async function confirmTarget() {
  let targetId: string | undefined

  if (targetNiche.value || targetPlatform.value || targetPainPoint.value) {
    savingTarget.value = true
    try {
      const { data } = await saveTarget({
        name: targetName.value || `${targetNiche.value || 'General'} via ${targetPlatform.value || 'Mixed'}`,
        niche: targetNiche.value || 'General',
        platform: targetPlatform.value || 'Mixed',
        pain_point: targetPainPoint.value || ''
      })
      targetId = data.target.id
    } catch (e) {
      // Non-fatal: continue without a target, but tell the user we dropped it
      console.error('saveTarget failed', e)
      toast.add('Could not save target — generating without it', 'error')
    }
    savingTarget.value = false
  }

  showTargetModal.value = false

  if (pendingAction.value === 'all') {
    generateAll(targetId)
  } else {
    generate(pendingType.value, targetId)
  }
}

function skipTarget() {
  showTargetModal.value = false
  if (pendingAction.value === 'all') {
    generateAll()
  } else {
    generate(pendingType.value)
  }
}

// ── Core generation ─────────────────────────────────────────────────────────

async function generate(type: string, targetId?: string) {
  if (!auth.canGenerate && !auth.isPro) {
    error.value = 'Free tier limit reached. Upgrade to Pro for unlimited generations.'
    return
  }

  generating.value = { ...generating.value, [type]: true }
  // Clear stale failed marker when retrying
  failed.value = failed.value.filter(t => t !== type)
  error.value = ''
  track('generate_start', { content_type: type })

  try {
    await generateContent(type, targetId)
    completed.value.push(type)
    track('generate_complete', { content_type: type })
    auth.refreshPlan()
    const ct = contentTypes.find(c => c.type === type)
    toast.add(`${ct?.title ?? type} generated!`, 'success')
  } catch (e: unknown) {
    failed.value.push(type)
    const msg = apiErrorMessage(e, 'Generation failed. Please try again.')
    // Show the last error in the banner but don't wipe it if a later success comes in
    error.value = msg
  } finally {
    // Remove this type from the in-flight map
    const next = { ...generating.value }
    delete next[type]
    generating.value = next
  }
}

async function generateAll(targetId?: string) {
  error.value = ''

  // Parallel fire-and-await: kick off all 6 (minus already-done) at once.
  // Promise.allSettled so one failure doesn't abort the others.
  const pending = contentTypes.filter(ct => !completed.value.includes(ct.type))

  await Promise.allSettled(
    pending.map(ct => generate(ct.type, targetId))
  )
}

// ── Upgrade ─────────────────────────────────────────────────────────────────

async function handleUpgrade(priceId: string) {
  track('upgrade_click', { source: 'generate', price_id: priceId })
  try {
    const { data } = await createCheckout(priceId)
    trackBeginCheckout(priceId, 'generate')
    window.location.href = data.url
  } catch {
    error.value = 'Failed to start checkout. Please try again.'
  }
}

function viewWorkspace() {
  // Open the tab of the most recently generated type, not an empty default tab
  const lastType = completed.value[completed.value.length - 1]
  router.push(lastType ? { path: '/workspace', query: { tab: lastType } } : '/workspace')
}

// ── Escape key closes modal ──────────────────────────────────────────────────

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && showTargetModal.value) closeModal()
}

// ── Target dialog focus (keyboard + screen readers, T-0636) ─────────────────
// The dialog is teleported to <body>, outside #app. Before, focus stayed on the page behind the
// dark backdrop: Tab walked through the 6 Generate buttons first and never reached the dialog.
// Now, while it is open, the page behind is inert, focus starts on the dialog itself (not on
// the URL field: on phones that would pop the keyboard up over it), and on close focus goes
// back to the button that opened it.
const modalPanel = ref<HTMLElement | null>(null)
let modalOpener: HTMLElement | null = null

watch(showTargetModal, async (open) => {
  const pageBehind = document.getElementById('app')
  if (open) {
    modalOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    pageBehind?.setAttribute('inert', '')
    await nextTick()
    modalPanel.value?.focus()
  } else {
    pageBehind?.removeAttribute('inert')
    // If generation has started, the opener may be disabled or gone: focus then stays put
    modalOpener?.focus({ preventScroll: true })
    modalOpener = null
  }
})

onMounted(() => window.addEventListener('keydown', onKeyDown))
onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  // Left the page with the dialog open (browser back): don't leave the next page inert
  document.getElementById('app')?.removeAttribute('inert')
})
</script>

<template>
  <AppNav />
  <!-- main landmark: screen readers can jump straight to the content (T-0636) -->
  <main class="pt-24 pb-16 px-4 sm:px-6 max-w-3xl mx-auto">

    <!-- Header -->
    <div class="text-center mb-10">
      <h1 class="text-3xl font-bold mb-2">
        <i class="fa-solid fa-wand-magic-sparkles text-brand-light mr-2"></i>
        Generate Content
      </h1>
      <p class="text-text-2">AI creates tailored content from your profile. Generate one at a time or all at once.</p>
    </div>

    <!-- Upgrade banner for free users who hit the limit -->
    <div v-if="!auth.isPro && !auth.canGenerate" class="bg-surface border border-brand/30 rounded-2xl p-8 text-center mb-8">
      <h2 class="text-xl font-bold mb-2">Free Preview Used</h2>
      <p class="text-text-2 mb-6">Upgrade to unlock unlimited generations and regenerating any piece with your feedback.</p>
      <div class="flex flex-col sm:flex-row gap-3 justify-center">
        <button
          @click="handleUpgrade('price_1TJr2B8gBja0qkMx2ZfnugJ4')"
          class="px-6 py-3 bg-brand hover:bg-brand-dark text-white font-semibold rounded-xl cursor-pointer border-0 transition"
        >
          Pro — $9/mo
        </button>
        <button
          @click="handleUpgrade('price_1TJr2H8gBja0qkMxM6sic98C')"
          class="px-6 py-3 bg-accent/20 hover:bg-accent/30 text-accent-light font-semibold rounded-xl cursor-pointer border border-accent/30 transition"
        >
          Lifetime — $69
        </button>
      </div>
    </div>

    <!-- Welcome: first piece right after onboarding -->
    <div
      v-if="isWelcome && (auth.canGenerate || auth.isPro) && completed.length === 0 && !anyGenerating"
      class="bg-brand/10 border border-brand/40 rounded-2xl p-6 text-center mb-8"
    >
      <h2 class="text-xl font-bold mb-1">
        <i class="fa-solid fa-circle-check text-success mr-2"></i>Your profile is ready
      </h2>
      <p class="text-sm text-text-2 mb-5">
        Let's write your first client outreach — personalized from your projects.
        <span v-if="!auth.isPro" class="block text-xs text-text-3 mt-1">This uses your free generation.</span>
      </p>
      <button
        @click="startGenerate(RECOMMENDED_FIRST_TYPE)"
        class="px-8 py-4 bg-brand hover:bg-brand-dark text-white font-bold rounded-xl cursor-pointer border-0 transition shadow-lg shadow-brand/20"
      >
        <i class="fa-solid fa-envelope-open-text mr-2"></i>Write my first outreach
      </button>
    </div>

    <!-- Generate All button (Pro only — free tier has a single generation) -->
    <div v-if="auth.isPro" class="text-center mb-8 space-y-2">
      <div class="flex items-center justify-center gap-3">
        <button
          @click="startGenerateAll"
          :disabled="anyGenerating"
          class="px-8 py-4 bg-brand hover:bg-brand-dark text-white font-bold rounded-xl cursor-pointer border-0 transition shadow-lg shadow-brand/20 disabled:opacity-50 text-base"
        >
          <i v-if="anyGenerating" class="fa-solid fa-spinner fa-spin mr-2"></i>
          <i v-else class="fa-solid fa-bolt mr-2"></i>
          {{ anyGenerating
              ? `Generating ${Object.keys(generating).length} in parallel...`
              : 'Generate All Content' }}
        </button>
      </div>

      <!-- Progress hint -->
      <p v-if="!anyGenerating" class="text-xs text-text-3">
        Generates all 6 content types in parallel — takes ~30 seconds.
      </p>
      <p v-if="anyGenerating" class="text-xs text-text-3">
        {{ completed.length }} of {{ contentTypes.length }} done — keep this tab open
      </p>
    </div>

    <!-- Error -->
    <div
      v-if="error"
      class="bg-danger/10 border border-danger/30 rounded-lg p-4 text-danger text-sm text-center mb-6"
    >
      {{ error }}
    </div>

    <!-- Content types — visual progress list -->
    <div class="space-y-3">
      <div
        v-for="ct in contentTypes"
        :key="ct.type"
        class="bg-surface border border-border rounded-xl p-5 flex items-center justify-between gap-4"
        :class="{
          'border-success/40 bg-success/5': getStatus(ct.type) === 'done',
          'border-danger/40 bg-danger/5': getStatus(ct.type) === 'failed',
          'border-brand/40': getStatus(ct.type) === 'generating',
        }"
      >
        <!-- Left: icon + name + time -->
        <div class="flex items-center gap-4 min-w-0">
          <div class="text-xl text-brand-light w-8 text-center shrink-0">
            <i :class="ct.icon"></i>
          </div>
          <div class="min-w-0">
            <h2 class="font-medium text-sm">{{ ct.title }}</h2>
            <p class="text-xs text-text-3">{{ ct.time }}</p>
          </div>
        </div>

        <!-- Right: status indicator + action button -->
        <div class="flex items-center gap-3 shrink-0">
          <!-- Status icon -->
          <span v-if="getStatus(ct.type) === 'generating'" class="text-brand-light">
            <i class="fa-solid fa-spinner fa-spin text-base"></i>
          </span>
          <span v-else-if="getStatus(ct.type) === 'done'" class="text-success-light text-sm font-medium">
            <i class="fa-solid fa-circle-check mr-1"></i> Done
          </span>
          <span v-else-if="getStatus(ct.type) === 'failed'" class="text-danger text-sm font-medium">
            <i class="fa-solid fa-circle-xmark mr-1"></i> Failed
          </span>
          <span v-else class="w-2 h-2 rounded-full bg-text-3 inline-block"></span>

          <!-- Generate button (only when not done) -->
          <button
            v-if="getStatus(ct.type) !== 'done' && (auth.canGenerate || auth.isPro)"
            @click="startGenerate(ct.type)"
            :disabled="!!generating[ct.type]"
            class="px-4 py-2 bg-surface-2 hover:bg-surface-3 text-text text-sm font-medium rounded-lg cursor-pointer border-0 transition disabled:opacity-50"
          >
            {{ getStatus(ct.type) === 'failed' ? 'Retry' : getStatus(ct.type) === 'generating' ? 'Working…' : 'Generate' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Writers need your own details first, so they open their form in the workspace -->
    <h2 class="text-lg font-bold mt-10 mb-3">Write from your own details</h2>
    <div class="space-y-3">
      <router-link
        v-for="w in WRITERS"
        :key="w.type"
        :to="{ path: '/workspace', query: { tab: w.type } }"
        class="bg-surface border border-border hover:border-brand/40 rounded-xl p-5 flex items-center gap-4 no-underline text-text transition"
      >
        <span class="text-xl text-brand-light w-8 text-center shrink-0"><i :class="w.icon"></i></span>
        <span class="min-w-0 flex-1">
          <span class="block font-medium text-sm">{{ w.title }}</span>
          <span class="block text-xs text-text-3">{{ w.blurb }}</span>
        </span>
        <i class="fa-solid fa-chevron-right text-text-3 shrink-0"></i>
      </router-link>
    </div>

    <!-- View workspace button -->
    <div v-if="completed.length > 0" class="text-center mt-8">
      <button
        @click="viewWorkspace"
        class="px-6 py-3 bg-success/20 hover:bg-success/30 text-success-light font-semibold rounded-xl cursor-pointer border border-success/30 transition"
      >
        <i class="fa-solid fa-eye mr-2"></i>
        View Generated Content
      </button>
    </div>
  </main>

  <!-- ── Target Context Modal (inline Teleport) ──────────────────────────── -->
  <Teleport to="body">
    <Transition name="modal">
      <!-- overflow-y-auto + the panel's m-auto: centred as before when it fits; on a phone held
           sideways (or a short phone) the dialog is taller than the screen and used to be cut
           off at the top and bottom (Close and Skip couldn't be reached). Now it starts at the
           top and scrolls; overscroll-contain keeps the page behind from scrolling along. (T-0636) -->
      <div
        v-if="showTargetModal"
        class="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex overflow-y-auto overscroll-contain p-4"
        @click.self="closeModal"
      >
        <!-- tabindex -1 + ref: focus starts here when the dialog opens (no ring on the panel;
             the next Tab goes to Close) -->
        <div ref="modalPanel" tabindex="-1" class="m-auto bg-surface border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl focus:outline-none" role="dialog" aria-modal="true" aria-labelledby="target-modal-title">

          <!-- Title -->
          <div class="flex items-start justify-between mb-6">
            <div>
              <h2 id="target-modal-title" class="text-lg font-bold">Who Are You Targeting?</h2>
              <p class="text-text-3 text-sm mt-1">Tailor content for a specific audience or skip for general output.</p>
            </div>
            <button
              @click="closeModal"
              class="text-text-3 hover:text-text transition ml-4 mt-0.5 cursor-pointer border-0 bg-transparent p-2 -m-1"
              aria-label="Close"
            >
              <i class="fa-solid fa-xmark text-lg"></i>
            </button>
          </div>

          <!-- Fields -->
          <div class="space-y-4 mb-6">
            <!-- Prospect URL (AI fills the fields below) -->
            <div>
              <label for="target-url" class="block text-sm font-medium text-text-2 mb-1.5">
                Their website <span class="text-xs text-text-3 font-normal">— we'll fill in the rest</span>
              </label>
              <form @submit.prevent="analyzeProspect" class="flex gap-2">
                <input
                  id="target-url"
                  v-model="prospectUrl"
                  type="text"
                  inputmode="url"
                  autocapitalize="off"
                  placeholder="theircompany.com"
                  class="flex-1 min-w-0 bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
                />
                <button
                  type="submit"
                  :disabled="analyzingProspect || !prospectUrl.trim()"
                  class="px-4 py-2.5 bg-brand/20 hover:bg-brand/30 text-brand-light text-sm font-medium rounded-lg cursor-pointer border-0 transition disabled:opacity-40 whitespace-nowrap"
                >
                  <i :class="analyzingProspect ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-wand-magic-sparkles'" class="mr-1"></i>
                  {{ analyzingProspect ? 'Reading…' : 'Analyze' }}
                </button>
              </form>
              <p v-if="prospectError" class="mt-1.5 text-xs text-danger">{{ prospectError }}</p>
              <p v-else-if="targetName" class="mt-1.5 text-xs text-success">
                <i class="fa-solid fa-circle-check mr-1"></i>Targeting {{ targetName }} — edit anything below
              </p>
            </div>

            <!-- Niche -->
            <div>
              <label for="target-niche" class="block text-sm font-medium text-text-2 mb-1.5">Niche</label>
              <select
                id="target-niche"
                v-model="targetNiche"
                class="w-full bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text text-sm focus:outline-none focus:border-brand transition appearance-none cursor-pointer"
              >
                <option value="">— Select niche —</option>
                <option v-for="n in nicheOptions" :key="n" :value="n">{{ n }}</option>
              </select>
            </div>

            <!-- Platform -->
            <div>
              <label for="target-platform" class="block text-sm font-medium text-text-2 mb-1.5">Platform</label>
              <select
                id="target-platform"
                v-model="targetPlatform"
                class="w-full bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text text-sm focus:outline-none focus:border-brand transition appearance-none cursor-pointer"
              >
                <option value="">— Select platform —</option>
                <option value="LinkedIn">LinkedIn</option>
                <option value="Cold Email">Cold Email</option>
                <option value="Upwork">Upwork</option>
                <option value="Twitter/X">Twitter/X</option>
                <option value="Warm Referrals">Warm Referrals</option>
                <option value="Mixed">Mixed</option>
              </select>
            </div>

            <!-- Pain Point -->
            <div>
              <label for="target-pain" class="block text-sm font-medium text-text-2 mb-1.5">Pain Point</label>
              <input
                id="target-pain"
                v-model="targetPainPoint"
                type="text"
                placeholder="What problem do they have?"
                class="w-full bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
              />
            </div>
          </div>

          <!-- Actions -->
          <div class="flex flex-col gap-3">
            <button
              @click="confirmTarget"
              :disabled="savingTarget"
              class="w-full px-5 py-3 bg-brand hover:bg-brand-dark disabled:opacity-60 text-white font-semibold rounded-xl cursor-pointer border-0 transition"
            >
              <i v-if="savingTarget" class="fa-solid fa-spinner fa-spin mr-2"></i>
              <i v-else class="fa-solid fa-bullseye mr-2"></i>
              Generate with Target
            </button>
            <button
              @click="skipTarget"
              :disabled="savingTarget"
              class="w-full px-5 py-3 bg-transparent hover:bg-surface-2 text-text-2 hover:text-text text-sm font-medium rounded-xl cursor-pointer border border-border transition"
            >
              Skip — use general profile
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}
.modal-enter-active .bg-surface,
.modal-leave-active .bg-surface {
  transition: transform 0.2s ease, opacity 0.2s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from .bg-surface {
  transform: translateY(12px);
  opacity: 0;
}
</style>
