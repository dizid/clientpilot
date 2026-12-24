<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useProfileStore } from '@/stores/profile'
import { useAuthStore } from '@/stores/auth'
import { useToastStore } from '@/stores/toast'
import { track } from '@/lib/analytics'
import { apiErrorMessage } from '@/lib/api'
import AppNav from '@/components/AppNav.vue'
import ProfileImport from '@/components/ProfileImport.vue'
import { takePendingImportUrl } from '@/lib/pending-import'

const profileStore = useProfileStore()
const auth = useAuthStore()
const toast = useToastStore()
const router = useRouter()
const route = useRoute()
// 'import' = one-URL AI import (default for new users), 'form' = classic 4-step wizard.
// null until the profile has loaded, so we don't flash the wrong screen.
const mode = ref<'import' | 'form' | null>(null)
// The import screen stays mounted once shown (hidden behind the form), so going Back to it
// shows the same URL / review instead of starting over (or re-running the AI import).
const importMounted = ref(false)
watch(mode, (m) => { if (m === 'import') importMounted.value = true })
// Portfolio URL entered on the landing page (auto-imports on arrival)
const pendingImportUrl = ref('')
const step = ref(1)
const saving = ref(false)
const newSkill = ref('')
const newTech = ref('')
const showProjectForm = ref(false)

// Auto-save key
const STORAGE_KEY = 'clientpilot_onboarding_draft'

// Project form state
const newProject = ref({
  name: '',
  description: '',
  url: '',
  tech: '' as string,
  timeline: ''
})

// Step validation touched state — only show errors after user interacts
const touched = ref({
  headline: false,
  bio: false,
  experience_years: false,
  skills: false,
  tech_stack: false,
  projects: false,
  social_links: false,
  target_market: false,
  availability: false
})

// ─── Skill & tech suggestions ──────────────────────────────────────────────

// Step names: the label under the step dots and the dots' screen-reader names
const STEP_NAMES = ['About You', 'Skills & Stack', 'Projects', 'Links & Market']

const SKILL_SUGGESTIONS = [
  'AI Integration', 'API Development', 'Frontend', 'Backend',
  'DevOps', 'UI/UX', 'Mobile', 'E-commerce', 'Performance', 'Security'
]

const TECH_SUGGESTIONS = [
  'Vue 3', 'React', 'Node.js', 'TypeScript', 'Python',
  'PostgreSQL', 'AWS', 'Firebase', 'Docker', 'Next.js'
]

// ─── Validation ────────────────────────────────────────────────────────────

const errors = computed(() => {
  const p = profileStore.profile
  const sl = p.social_links as Record<string, string>
  const hasAnyLink = !!(sl.github || sl.linkedin || sl.twitter || sl.website || sl.devto)

  return {
    headline: p.headline.trim().length === 0
      ? 'Headline is required.'
      : p.headline.trim().length < 10
        ? 'At least 10 characters.'
        : '',
    bio: p.bio.trim().length === 0
      ? 'Bio is required.'
      : p.bio.trim().length < 30
        ? 'At least 30 characters — give a bit more detail.'
        : '',
    // An emptied number field gives '' (not a number), which the server rejects
    experience_years: typeof p.experience_years !== 'number' || Number.isNaN(p.experience_years) ||
      p.experience_years < 0 || p.experience_years > 50
      ? 'Enter a value between 0 and 50.'
      : '',
    skills: p.skills.length < 2 ? 'Add at least 2 skills.' : '',
    tech_stack: p.tech_stack.length < 2 ? 'Add at least 2 technologies.' : '',
    projects: '', // optional — but nudge shown
    social_links: !hasAnyLink ? 'Add at least one link.' : '',
    target_market: p.target_market === '' ? 'Please select a target market.' : '',
    availability: p.availability === '' ? 'Please select your availability.' : ''
  }
})

const step1Valid = computed(() =>
  errors.value.headline === '' &&
  errors.value.bio === '' &&
  errors.value.experience_years === ''
)

const step2Valid = computed(() =>
  errors.value.skills === '' &&
  errors.value.tech_stack === ''
)

// Step 3: always passable (skip option shown)
const step3Valid = computed(() => true)

const step4Valid = computed(() =>
  errors.value.social_links === '' &&
  errors.value.target_market === '' &&
  errors.value.availability === ''
)

// ─── Completeness score ────────────────────────────────────────────────────

const completenessScore = computed(() => {
  const p = profileStore.profile
  const sl = p.social_links as Record<string, string>
  const checks = [
    p.headline.trim().length >= 10,
    p.bio.trim().length >= 30,
    p.skills.length >= 2,
    p.tech_stack.length >= 2,
    p.projects.length >= 1,
    !!(sl.github || sl.linkedin || sl.twitter || sl.website || sl.devto),
    p.target_market !== '',
    p.availability !== ''
  ]
  return Math.round((checks.filter(Boolean).length / checks.length) * 100)
})

// ─── Step completion status (for step indicators) ──────────────────────────

const stepComplete = computed(() => ({
  1: step1Valid.value,
  2: step2Valid.value,
  3: profileStore.profile.projects.length >= 1,
  4: step4Valid.value
}))

// ─── Estimated time remaining ──────────────────────────────────────────────

const timeRemaining = computed(() => {
  const mins = [5, 4, 2, 1]
  return mins[step.value - 1] ?? 1
})

// ─── Auto-save ─────────────────────────────────────────────────────────────

function saveDraft() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profileStore.profile))
  } catch {
    // localStorage unavailable — ignore silently
  }
}

function loadDraft(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return false
    const draft = JSON.parse(raw)
    // Merge into profile (keep store shape intact)
    Object.assign(profileStore.profile, draft)
    return true
  } catch {
    return false
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

watch(
  () => JSON.stringify(profileStore.profile),
  () => { saveDraft() },
  { deep: true }
)

// ─── Mount ─────────────────────────────────────────────────────────────────

onMounted(async () => {
  // Try draft first (faster, prevents data loss on refresh)
  const hadDraft = loadDraft()
  // Always also fetch from API to get the latest saved state
  await profileStore.load()
  // If we had no draft, the API data is already in the store
  // If we had a draft, the draft was overwritten by load() above — re-apply
  if (hadDraft) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const draft = JSON.parse(raw)
        Object.assign(profileStore.profile, draft)
      }
    } catch {
      // ignore
    }
  }
  // Fresh profile → offer the one-URL import; existing profile/draft → straight to the form
  // A URL from the landing page always wins: go straight to the import.
  pendingImportUrl.value = takePendingImportUrl()
  const p = profileStore.profile
  startMode.value = pendingImportUrl.value || (!p.headline.trim() && p.projects.length === 0) ? 'import' : 'form'
  // A landing-page URL starts on the import screen; a reload on the review has no import
  // result left to show. Both open /onboarding without a step.
  if (route.query.step && (pendingImportUrl.value || route.query.step === 'review')) {
    await router.replace({ query: {} })
  }
  showScreen(screenOf(route.query.step))
})

// ─── Screens in the address (T-0636 round 8, Dec 8 2026) ──────────────────
// The import screen, its review and the 4 form steps are all this one page, so the phone's
// Back button used to leave sign-up (back to the sign-in page) from any of them. Each screen
// now has its own history step: /onboarding?step=1..4 (form), ?step=review (import result),
// ?step=import (import opened from the Projects step); /onboarding without a step is the
// screen the user started on (startMode). Back/Forward move one screen; the in-page Back
// buttons use the real Back when the history step before is that screen, so steps never pile
// up. Every screen change starts at the top (router scrollBehavior) with focus on its title.
type Screen = 'import' | 'review' | 1 | 2 | 3 | 4
const startMode = ref<'import' | 'form'>('import')

/** The screen a ?step value stands for. */
function screenOf(stepParam: unknown): Screen {
  if (stepParam === 'review' || stepParam === 'import') return stepParam
  const n = Number(stepParam)
  if (typeof stepParam === 'string' && (n === 1 || n === 2 || n === 3 || n === 4)) return n
  return startMode.value === 'form' ? 1 : 'import'
}

function showScreen(screen: Screen) {
  if (typeof screen === 'number') {
    mode.value = 'form'
    step.value = screen
  } else {
    mode.value = 'import'
  }
}

/** The setup screen of the history step before this one (undefined: that step isn't the setup). */
function screenBefore(): Screen | undefined {
  const back = (window.history.state as { back?: unknown } | null)?.back
  if (typeof back !== 'string') return undefined
  const before = router.resolve(back)
  return before.name === 'onboarding' ? screenOf(before.query.step) : undefined
}

/** Go to a screen: 'push' adds a history step; 'back' / 'back-or-push' use the real Back when
 *  the history step before is that screen, else they replace this step / add one. */
function goTo(screen: Screen, how: 'push' | 'back' | 'back-or-push') {
  if (how !== 'push' && screenBefore() === screen) router.back()
  else if (how === 'back') router.replace({ query: { step: String(screen) } })
  else router.push({ query: { step: String(screen) } })
}

/** Keyboard + screen-reader users: the button they pressed is gone, so put focus on the new
 *  screen's title (without scrolling; the router already scrolled to the top). */
async function focusScreenTitle() {
  await nextTick()
  const title = mode.value === 'form'
    ? document.querySelector<HTMLElement>(`main [data-step-title="${step.value}"]`)
    : [...document.querySelectorAll<HTMLElement>('main h1')].find((h) => h.offsetParent !== null)
  title?.focus({ preventScroll: true })
}

// Back/Forward, and every goTo() above, land here
watch(() => route.query.step, () => {
  if (route.name !== 'onboarding' || mode.value === null) return
  showScreen(screenOf(route.query.step))
  focusScreenTitle()
})

/** The import screen's "Fill in the form manually" / "Edit everything in detail": the form step
 *  the user was on (step 1 the first time; the Projects step when the import was opened there). */
function openForm() {
  goTo(step.value as Screen, 'back-or-push')
}

/** Try another source (import review): back to the import screen. */
function backToImport() {
  goTo('import', 'back')
}

// ─── Import → save ─────────────────────────────────────────────────────────

/** Save from the import review screen; if anything is still missing, send the user to that form step. */
function saveFromImport() {
  touchStep1()
  touchStep2()
  touchStep4()
  const firstInvalid = !step1Valid.value ? 1 : !step2Valid.value ? 2 : !step4Valid.value ? 4 : 0
  if (firstInvalid === 0) {
    track('onboarding_complete_via_import')
    finish()
    return
  }
  toast.add('Almost there — a few fields need a bit more detail.', 'info', 4000)
  goTo(firstInvalid as Screen, 'push')
}

// ─── Skills & Tech ─────────────────────────────────────────────────────────

function addSkill(value?: string) {
  const s = (value ?? newSkill.value).trim()
  if (s && !profileStore.profile.skills.includes(s)) {
    profileStore.profile.skills.push(s)
    newSkill.value = ''
  }
  touched.value.skills = true
}

function removeSkill(i: number) {
  profileStore.profile.skills.splice(i, 1)
  touched.value.skills = true
}

function addTech(value?: string) {
  const t = (value ?? newTech.value).trim()
  if (t && !profileStore.profile.tech_stack.includes(t)) {
    profileStore.profile.tech_stack.push(t)
    newTech.value = ''
  }
  touched.value.tech_stack = true
}

function removeTech(i: number) {
  profileStore.profile.tech_stack.splice(i, 1)
  touched.value.tech_stack = true
}

// ─── Projects ──────────────────────────────────────────────────────────────

function addProject() {
  const p = newProject.value
  if (!p.name.trim()) return
  profileStore.profile.projects.push({
    name: p.name.trim(),
    description: p.description.trim(),
    url: p.url.trim(),
    tech: p.tech.split(',').map(t => t.trim()).filter(Boolean),
    timeline: p.timeline.trim()
  })
  newProject.value = { name: '', description: '', url: '', tech: '', timeline: '' }
  showProjectForm.value = false
  touched.value.projects = true
}

function removeProject(i: number) {
  profileStore.profile.projects.splice(i, 1)
}

// ─── Step navigation ───────────────────────────────────────────────────────

function touchStep1() {
  touched.value.headline = true
  touched.value.bio = true
  touched.value.experience_years = true
}

function touchStep2() {
  touched.value.skills = true
  touched.value.tech_stack = true
}

function touchStep4() {
  touched.value.social_links = true
  touched.value.target_market = true
  touched.value.availability = true
}

function goToStep(target: number) {
  // Allow jumping to any step (clickable indicators); Back returns to the step before the jump
  if (target !== step.value) goTo(target as Screen, 'push')
}

function nextStep() {
  if (step.value === 1) {
    touchStep1()
    if (!step1Valid.value) return
    track('onboarding_step', { step: 2 })
    goTo(2, 'push')
  } else if (step.value === 2) {
    touchStep2()
    if (!step2Valid.value) return
    track('onboarding_step', { step: 3 })
    goTo(3, 'push')
  } else if (step.value === 3) {
    track('onboarding_step', { step: 4 })
    goTo(4, 'push')
  } else if (step.value === 4) {
    touchStep4()
    if (!step4Valid.value) return
    finish()
  }
}

function prevStep() {
  if (step.value > 1) goTo((step.value - 1) as Screen, 'back')
}

// ─── Finish ────────────────────────────────────────────────────────────────

// A failed save used to leave the user on the last step with no message (audit)
const saveError = ref('')

async function finish() {
  saving.value = true
  saveError.value = ''
  try {
    await profileStore.save()
    auth.markProfileSaved()
    track('onboarding_complete')
    clearDraft()
    router.push({ path: '/generate', query: { welcome: '1' } })
  } catch (e) {
    saveError.value = apiErrorMessage(e, "We couldn't save your profile. Check your connection and try again.")
  } finally {
    saving.value = false
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function fieldClass(hasError: boolean, isTouched: boolean): string {
  if (!isTouched) return 'border-border focus:border-brand'
  if (hasError) return 'border-danger focus:border-danger'
  return 'border-success focus:border-success'
}
</script>

<template>
  <AppNav />

  <!-- main landmark: screen readers can jump straight to the content (T-0636) -->
  <main class="pt-20 pb-20 px-4 sm:px-6 max-w-2xl mx-auto">

    <!-- One-URL AI import (default for new users) -->
    <!-- Stays mounted (hidden) behind the form once shown, so Back to it keeps its URL/review (T-0636) -->
    <ProfileImport
      v-if="importMounted"
      v-show="mode === 'import'"
      :saving="saving"
      :initial-url="pendingImportUrl"
      :show-review="route.query.step === 'review'"
      @save="saveFromImport"
      @manual="openForm"
      @reviewed="goTo('review', 'push')"
      @start-over="backToImport"
    />
    <!-- The import screen saves through finish() too: show a failed save here as well (T-0517) -->
    <p v-if="mode === 'import' && saveError" role="alert" class="mt-3 text-sm text-danger text-center">{{ saveError }}</p>

    <template v-if="mode === 'form'">

    <!-- Quick Start Banner -->
    <div class="mb-6 bg-accent/10 border border-accent/30 rounded-xl px-4 py-3 flex items-start gap-3">
      <i class="fa-solid fa-bolt text-accent mt-0.5 shrink-0"></i>
      <div class="text-sm">
        <span class="font-semibold text-accent">Just want to try it?</span>
        <span class="text-text-2 ml-1">Fill in your headline, 3 skills, and 1 project — that's enough to generate content.</span>
      </div>
    </div>

    <!-- Header + Completeness -->
    <div class="text-center mb-8">
      <h1 class="text-2xl sm:text-3xl font-bold mb-1">Set Up Your Profile</h1>
      <p class="text-text-2 text-sm">The more detail you provide, the better your generated content will be.</p>

      <!-- Completeness bar -->
      <div class="mt-5">
        <div class="flex items-center justify-between mb-1.5">
          <span class="text-xs text-text-3 font-medium">Profile completeness</span>
          <span class="text-xs font-bold" :class="completenessScore >= 75 ? 'text-success' : completenessScore >= 40 ? 'text-accent' : 'text-text-3'">
            {{ completenessScore }}%
          </span>
        </div>
        <div class="h-1.5 bg-surface-2 rounded-full overflow-hidden">
          <div
            class="h-full rounded-full transition-all duration-500"
            :class="completenessScore >= 75 ? 'bg-success' : completenessScore >= 40 ? 'bg-accent' : 'bg-brand'"
            :style="{ width: completenessScore + '%' }"
          ></div>
        </div>
      </div>

      <!-- Step indicators -->
      <div class="flex items-center justify-center gap-2 mt-5">
        <template v-for="s in 4" :key="s">
          <button
            @click="goToStep(s)"
            :aria-label="`Step ${s}: ${STEP_NAMES[s - 1]}${stepComplete[s as 1|2|3|4] ? ' (done)' : ''}`"
            :aria-current="step === s ? 'step' : undefined"
            class="flex items-center gap-1.5 cursor-pointer border-0 bg-transparent p-0"
          >
            <div
              :class="[
                'w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all',
                step === s
                  ? 'bg-brand text-white ring-2 ring-brand/40'
                  : stepComplete[s as 1|2|3|4]
                    ? 'bg-success text-white'
                    : 'bg-surface-2 text-text-3'
              ]"
            >
              <i v-if="stepComplete[s as 1|2|3|4] && step !== s" class="fa-solid fa-check text-xs"></i>
              <span v-else>{{ s }}</span>
            </div>
          </button>
          <div
            v-if="s < 4"
            :class="['h-px w-8 sm:w-12 transition-colors duration-300', stepComplete[s as 1|2|3|4] ? 'bg-success/50' : 'bg-surface-3']"
          ></div>
        </template>
      </div>

      <!-- Step label + time -->
      <div class="mt-2 flex items-center justify-center gap-3">
        <span class="text-xs text-text-3">
          Step {{ step }} of 4 —
          <span class="font-medium text-text-2">
            {{ STEP_NAMES[step - 1] }}
          </span>
        </span>
        <span class="text-xs text-text-3">
          <i class="fa-regular fa-clock mr-1"></i>~{{ timeRemaining }} min left
        </span>
      </div>
    </div>

    <!-- ──────────────────────────────────────────────────────────
         STEP 1: About You
    ─────────────────────────────────────────────────────────── -->
    <Transition name="slide" mode="out-in">
      <div v-if="step === 1" key="step1" class="bg-surface border border-border rounded-2xl p-6 sm:p-8 space-y-5">
        <h2 data-step-title="1" tabindex="-1" class="text-lg font-semibold outline-none">About You</h2>

        <!-- Headline -->
        <div>
          <label for="ob-headline" class="block text-sm font-medium text-text-2 mb-1.5">
            Professional Headline
            <span class="text-danger ml-0.5">*</span>
          </label>
          <div class="relative">
            <input
              id="ob-headline"
              v-model="profileStore.profile.headline"
              @blur="touched.headline = true"
              type="text"
              placeholder="Full-Stack Developer | Vue 3, Node.js &amp; AI Integration"
              :class="['w-full px-4 py-3 bg-surface-2 border rounded-lg text-text placeholder-text-3 focus:outline-none transition pr-10', fieldClass(errors.headline !== '', touched.headline)]"
            />
            <i
              v-if="touched.headline && errors.headline === ''"
              class="fa-solid fa-circle-check absolute right-3 top-1/2 -translate-y-1/2 text-success text-sm"
            ></i>
          </div>
          <p v-if="touched.headline && errors.headline" class="mt-1 text-xs text-danger">{{ errors.headline }}</p>
          <p v-else class="mt-1 text-xs text-text-3">{{ profileStore.profile.headline.length }}/100 chars · Be specific about your specialty</p>
        </div>

        <!-- Bio -->
        <div>
          <label for="ob-bio" class="block text-sm font-medium text-text-2 mb-1.5">
            Short Bio
            <span class="text-danger ml-0.5">*</span>
          </label>
          <div class="relative">
            <textarea
              id="ob-bio"
              v-model="profileStore.profile.bio"
              @blur="touched.bio = true"
              rows="4"
              placeholder="I build fast, reliable web apps for startups. Shipped 15+ projects using Vue 3 and Node.js. I specialize in turning ideas into MVPs in 2-4 weeks."
              :class="['w-full px-4 py-3 bg-surface-2 border rounded-lg text-text placeholder-text-3 focus:outline-none transition resize-y', fieldClass(errors.bio !== '', touched.bio)]"
            ></textarea>
          </div>
          <div class="flex items-center justify-between mt-1">
            <p v-if="touched.bio && errors.bio" class="text-xs text-danger">{{ errors.bio }}</p>
            <p v-else class="text-xs text-text-3">{{ profileStore.profile.bio.length }}/500 chars · What do you do? Who do you help?</p>
            <i
              v-if="touched.bio && errors.bio === '' && profileStore.profile.bio.length > 0"
              class="fa-solid fa-circle-check text-success text-sm shrink-0 ml-2"
            ></i>
          </div>
        </div>

        <!-- Experience years -->
        <div>
          <label for="ob-years" class="block text-sm font-medium text-text-2 mb-1.5">
            Years of Experience
            <span class="text-danger ml-0.5">*</span>
          </label>
          <div class="flex items-center gap-3">
            <input
              id="ob-years"
              v-model.number="profileStore.profile.experience_years"
              @blur="touched.experience_years = true"
              type="number"
              min="0"
              max="50"
              placeholder="5"
              :class="['w-28 px-4 py-3 bg-surface-2 border rounded-lg text-text placeholder-text-3 focus:outline-none transition', fieldClass(errors.experience_years !== '', touched.experience_years)]"
            />
            <span class="text-sm text-text-3">years</span>
            <i
              v-if="touched.experience_years && errors.experience_years === ''"
              class="fa-solid fa-circle-check text-success text-sm"
            ></i>
          </div>
          <p v-if="touched.experience_years && errors.experience_years" class="mt-1 text-xs text-danger">{{ errors.experience_years }}</p>
        </div>

        <button
          @click="nextStep"
          :disabled="touched.headline && touched.bio && touched.experience_years && !step1Valid"
          class="w-full py-3 bg-brand hover:bg-brand-dark text-white font-semibold rounded-lg cursor-pointer border-0 transition disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Next: Skills &amp; Stack <i class="fa-solid fa-arrow-right ml-2"></i>
        </button>
      </div>
    </Transition>

    <!-- ──────────────────────────────────────────────────────────
         STEP 2: Skills & Stack
    ─────────────────────────────────────────────────────────── -->
    <Transition name="slide" mode="out-in">
      <div v-if="step === 2" key="step2" class="bg-surface border border-border rounded-2xl p-6 sm:p-8 space-y-6">
        <h2 data-step-title="2" tabindex="-1" class="text-lg font-semibold outline-none">Skills &amp; Tech Stack</h2>

        <!-- Skills -->
        <div>
          <label for="ob-skill" class="block text-sm font-medium text-text-2 mb-1.5">
            Skills
            <span class="text-danger ml-0.5">*</span>
            <span class="ml-2 text-xs text-text-3 font-normal">min. 2 required</span>
          </label>

          <!-- Suggestions -->
          <div class="flex flex-wrap gap-1.5 mb-2.5">
            <button
              v-for="suggestion in SKILL_SUGGESTIONS"
              :key="suggestion"
              @click="addSkill(suggestion)"
              :disabled="profileStore.profile.skills.includes(suggestion)"
              :class="[
                'px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer',
                profileStore.profile.skills.includes(suggestion)
                  ? 'bg-brand/20 text-brand-light border-brand/30 opacity-50 cursor-default'
                  : 'bg-surface-2 text-text-3 border-border hover:border-brand hover:text-brand-light'
              ]"
            >
              <i v-if="profileStore.profile.skills.includes(suggestion)" class="fa-solid fa-check mr-1 text-xs"></i>
              {{ suggestion }}
            </button>
          </div>

          <!-- Add input -->
          <div class="flex gap-2 mb-2">
            <input
              id="ob-skill"
              v-model="newSkill"
              @keyup.enter="addSkill()"
              @blur="touched.skills = true"
              type="text"
              placeholder="Or type a custom skill..."
              class="flex-1 min-w-0 px-3 py-2 bg-surface-2 border border-border rounded-lg text-text placeholder-text-3 text-sm focus:outline-none focus:border-brand transition"
            />
            <button
              @click="addSkill()"
              class="px-4 py-2 bg-brand/20 text-brand-light rounded-lg cursor-pointer border-0 text-sm font-medium hover:bg-brand/30 transition"
            >
              Add
            </button>
          </div>

          <!-- Added skills -->
          <div class="flex flex-wrap gap-1.5 min-h-8">
            <span
              v-for="(skill, i) in profileStore.profile.skills"
              :key="i"
              class="inline-flex items-center gap-1.5 px-3 py-1 bg-brand/10 text-brand-light rounded-full text-xs font-medium border border-brand/20"
            >
              {{ skill }}
              <button @click="removeSkill(i)" :aria-label="`Remove ${skill}`" class="text-brand-light/50 hover:text-danger cursor-pointer bg-transparent border-0 text-xs leading-none px-2 py-1.5 -mx-2 -my-1.5">&times;</button>
            </span>
          </div>
          <p v-if="touched.skills && errors.skills" class="mt-1 text-xs text-danger">{{ errors.skills }}</p>
          <p v-else-if="profileStore.profile.skills.length >= 2" class="mt-1 text-xs text-success">
            <i class="fa-solid fa-circle-check mr-1"></i>{{ profileStore.profile.skills.length }} skills added
          </p>
        </div>

        <!-- Tech Stack -->
        <div>
          <label for="ob-tech" class="block text-sm font-medium text-text-2 mb-1.5">
            Tech Stack
            <span class="text-danger ml-0.5">*</span>
            <span class="ml-2 text-xs text-text-3 font-normal">min. 2 required</span>
          </label>

          <!-- Suggestions -->
          <div class="flex flex-wrap gap-1.5 mb-2.5">
            <button
              v-for="suggestion in TECH_SUGGESTIONS"
              :key="suggestion"
              @click="addTech(suggestion)"
              :disabled="profileStore.profile.tech_stack.includes(suggestion)"
              :class="[
                'px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer',
                profileStore.profile.tech_stack.includes(suggestion)
                  ? 'bg-surface-3 text-text-2 border-border-2 opacity-50 cursor-default'
                  : 'bg-surface-2 text-text-3 border-border hover:border-brand-light hover:text-text'
              ]"
            >
              <i v-if="profileStore.profile.tech_stack.includes(suggestion)" class="fa-solid fa-check mr-1 text-xs"></i>
              {{ suggestion }}
            </button>
          </div>

          <!-- Add input -->
          <div class="flex gap-2 mb-2">
            <input
              id="ob-tech"
              v-model="newTech"
              @keyup.enter="addTech()"
              @blur="touched.tech_stack = true"
              type="text"
              placeholder="Or type a technology..."
              class="flex-1 min-w-0 px-3 py-2 bg-surface-2 border border-border rounded-lg text-text placeholder-text-3 text-sm focus:outline-none focus:border-brand transition"
            />
            <button
              @click="addTech()"
              class="px-4 py-2 bg-brand/20 text-brand-light rounded-lg cursor-pointer border-0 text-sm font-medium hover:bg-brand/30 transition"
            >
              Add
            </button>
          </div>

          <!-- Added tech -->
          <div class="flex flex-wrap gap-1.5 min-h-8">
            <span
              v-for="(tech, i) in profileStore.profile.tech_stack"
              :key="i"
              class="inline-flex items-center gap-1.5 px-3 py-1 bg-surface-2 text-text-2 rounded-full text-xs font-medium border border-border"
            >
              {{ tech }}
              <button @click="removeTech(i)" :aria-label="`Remove ${tech}`" class="text-text-3 hover:text-danger cursor-pointer bg-transparent border-0 text-xs leading-none px-2 py-1.5 -mx-2 -my-1.5">&times;</button>
            </span>
          </div>
          <p v-if="touched.tech_stack && errors.tech_stack" class="mt-1 text-xs text-danger">{{ errors.tech_stack }}</p>
          <p v-else-if="profileStore.profile.tech_stack.length >= 2" class="mt-1 text-xs text-success">
            <i class="fa-solid fa-circle-check mr-1"></i>{{ profileStore.profile.tech_stack.length }} technologies added
          </p>
        </div>

        <div class="flex gap-3">
          <button @click="prevStep" class="flex-1 py-3 bg-surface-2 hover:bg-surface-3 text-text font-semibold rounded-lg cursor-pointer border-0 transition">
            <i class="fa-solid fa-arrow-left mr-2"></i>Back
          </button>
          <button
            @click="nextStep"
            class="flex-1 py-3 bg-brand hover:bg-brand-dark text-white font-semibold rounded-lg cursor-pointer border-0 transition"
          >
            Next: Projects <i class="fa-solid fa-arrow-right ml-2"></i>
          </button>
        </div>
      </div>
    </Transition>

    <!-- ──────────────────────────────────────────────────────────
         STEP 3: Projects
    ─────────────────────────────────────────────────────────── -->
    <Transition name="slide" mode="out-in">
      <div v-if="step === 3" key="step3" class="bg-surface border border-border rounded-2xl p-6 sm:p-8 space-y-5">
        <div>
          <h2 data-step-title="3" tabindex="-1" class="text-lg font-semibold outline-none">Your Best Projects</h2>
          <p class="text-sm text-text-2 mt-1">Add 2-4 projects that showcase your skills — these become case studies in your outreach.</p>
        </div>

        <!-- Existing projects as cards -->
        <div v-if="profileStore.profile.projects.length > 0" class="space-y-3">
          <div
            v-for="(project, i) in profileStore.profile.projects"
            :key="i"
            class="bg-surface-2 border border-border-2 rounded-xl p-4"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-2 mb-1">
                  <i class="fa-solid fa-folder text-brand-light text-xs shrink-0"></i>
                  <h3 class="font-semibold text-sm truncate">{{ project.name }}</h3>
                </div>
                <p v-if="project.description" class="text-xs text-text-3 line-clamp-2 mb-2">{{ project.description }}</p>
                <div class="flex flex-wrap gap-1.5">
                  <span
                    v-for="t in project.tech"
                    :key="t"
                    class="px-2 py-0.5 bg-surface-3 text-text-3 rounded text-xs"
                  >{{ t }}</span>
                </div>
                <div class="flex items-center gap-3 mt-2">
                  <span v-if="project.timeline" class="text-xs text-text-3">
                    <i class="fa-regular fa-clock mr-1"></i>{{ project.timeline }}
                  </span>
                  <a
                    v-if="project.url"
                    :href="project.url"
                    target="_blank"
                    rel="noopener"
                    class="text-xs text-brand-light hover:underline py-1 -my-1"
                    :aria-label="`View ${project.name} (opens in a new tab)`"
                  >
                    <i class="fa-solid fa-arrow-up-right-from-square mr-1 text-xs"></i>View
                  </a>
                </div>
              </div>
              <button
                @click="removeProject(i)"
                :aria-label="`Remove ${project.name}`"
                class="text-text-3 hover:text-danger cursor-pointer bg-transparent border-0 px-2 py-1 -mx-1 shrink-0 text-lg leading-none"
              >&times;</button>
            </div>
          </div>
        </div>

        <!-- Empty state -->
        <div v-else class="border border-dashed border-border-2 rounded-xl p-6 text-center">
          <i class="fa-regular fa-folder-open text-2xl text-text-3 mb-2"></i>
          <p class="text-sm text-text-3">No projects yet — add your first one below.</p>
        </div>

        <!-- Add project form toggle -->
        <div>
          <button
            v-if="!showProjectForm"
            @click="showProjectForm = true"
            class="w-full py-3 border border-dashed border-brand/40 text-brand-light text-sm font-medium rounded-xl hover:border-brand hover:bg-brand/5 transition cursor-pointer bg-transparent"
          >
            <i class="fa-solid fa-plus mr-2"></i>Add Project
          </button>

          <!-- Project form -->
          <div v-if="showProjectForm" class="border border-border-2 rounded-xl p-4 space-y-3 bg-surface-2">
            <div class="flex items-center justify-between mb-1">
              <span class="text-sm font-semibold text-text-2">New Project</span>
              <button @click="showProjectForm = false" aria-label="Close the new project form" class="text-text-3 hover:text-text cursor-pointer bg-transparent border-0 text-lg leading-none px-2 py-1 -mx-2 -my-1">&times;</button>
            </div>

            <input
              v-model="newProject.name"
              aria-label="Project name"
              type="text"
              placeholder="Project name (e.g. E-commerce Dashboard)"
              class="w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
            />

            <textarea
              v-model="newProject.description"
              aria-label="Project description"
              rows="2"
              placeholder="What does it do? What problem does it solve? (e.g. Inventory management SaaS that reduced manual work by 80%)"
              class="w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition resize-y"
            ></textarea>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <input
                  v-model="newProject.url"
                  aria-label="Project live URL (optional)"
                  type="url"
                  placeholder="Live URL (optional)"
                  class="w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
                />
                <button
                  type="button"
                  @click="goTo('import', 'push')"
                  class="mt-1 text-xs text-brand-light hover:underline bg-transparent border-0 p-0 cursor-pointer"
                >
                  <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Import all projects from your site
                </button>
              </div>
              <input
                v-model="newProject.timeline"
                aria-label="Project timeline"
                type="text"
                placeholder="Timeline (e.g. 3 weeks)"
                class="w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
              />
            </div>

            <input
              v-model="newProject.tech"
              aria-label="Project tech stack, comma separated"
              type="text"
              placeholder="Tech stack — comma separated (e.g. Vue 3, Node.js, PostgreSQL)"
              class="w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
            />

            <div class="flex gap-2 pt-1">
              <button
                @click="showProjectForm = false"
                class="px-4 py-2 bg-surface-3 text-text-2 rounded-lg cursor-pointer border-0 text-sm hover:bg-surface-2 transition"
              >
                Cancel
              </button>
              <button
                @click="addProject"
                :disabled="!newProject.name.trim()"
                class="px-5 py-2 bg-success/20 text-success rounded-lg cursor-pointer border-0 text-sm font-medium hover:bg-success/30 transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <i class="fa-solid fa-plus mr-1"></i>Add Project
              </button>
            </div>
          </div>
        </div>

        <!-- Skip note -->
        <p class="text-center text-xs text-text-3">
          <i class="fa-solid fa-info-circle mr-1"></i>
          Projects are optional for now — you can add them from your profile later.
        </p>

        <div class="flex gap-3">
          <button @click="prevStep" class="flex-1 py-3 bg-surface-2 hover:bg-surface-3 text-text font-semibold rounded-lg cursor-pointer border-0 transition">
            <i class="fa-solid fa-arrow-left mr-2"></i>Back
          </button>
          <button
            @click="nextStep"
            class="flex-1 py-3 bg-brand hover:bg-brand-dark text-white font-semibold rounded-lg cursor-pointer border-0 transition"
          >
            Next: Links &amp; Market <i class="fa-solid fa-arrow-right ml-2"></i>
          </button>
        </div>
      </div>
    </Transition>

    <!-- ──────────────────────────────────────────────────────────
         STEP 4: Links & Market
    ─────────────────────────────────────────────────────────── -->
    <Transition name="slide" mode="out-in">
      <div v-if="step === 4" key="step4" class="bg-surface border border-border rounded-2xl p-6 sm:p-8 space-y-6">
        <h2 data-step-title="4" tabindex="-1" class="text-lg font-semibold outline-none">Links &amp; Target Market</h2>

        <!-- Social links -->
        <div>
          <p class="block text-sm font-medium text-text-2 mb-1.5">
            Your Links
            <span class="text-danger ml-0.5">*</span>
            <span class="ml-2 text-xs text-text-3 font-normal">at least 1 required</span>
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label class="flex items-center gap-2 bg-surface-2 border border-border rounded-lg px-3 py-2.5 focus-within:border-brand transition cursor-text">
              <i class="fa-brands fa-github text-text-3 shrink-0"></i>
              <input
                v-model="(profileStore.profile.social_links as Record<string, string>).github"
                aria-label="GitHub profile URL"
                @blur="touched.social_links = true"
                type="url"
                placeholder="github.com/you"
                class="flex-1 bg-transparent text-text text-sm placeholder-text-3 focus:outline-none min-w-0"
              />
            </label>
            <label class="flex items-center gap-2 bg-surface-2 border border-border rounded-lg px-3 py-2.5 focus-within:border-brand transition cursor-text">
              <i class="fa-brands fa-linkedin text-text-3 shrink-0"></i>
              <input
                v-model="(profileStore.profile.social_links as Record<string, string>).linkedin"
                aria-label="LinkedIn profile URL"
                @blur="touched.social_links = true"
                type="url"
                placeholder="linkedin.com/in/you"
                class="flex-1 bg-transparent text-text text-sm placeholder-text-3 focus:outline-none min-w-0"
              />
            </label>
            <label class="flex items-center gap-2 bg-surface-2 border border-border rounded-lg px-3 py-2.5 focus-within:border-brand transition cursor-text">
              <i class="fa-brands fa-x-twitter text-text-3 shrink-0"></i>
              <input
                v-model="(profileStore.profile.social_links as Record<string, string>).twitter"
                aria-label="X (Twitter) profile URL"
                @blur="touched.social_links = true"
                type="url"
                placeholder="x.com/you"
                class="flex-1 bg-transparent text-text text-sm placeholder-text-3 focus:outline-none min-w-0"
              />
            </label>
            <label class="flex items-center gap-2 bg-surface-2 border border-border rounded-lg px-3 py-2.5 focus-within:border-brand transition cursor-text">
              <i class="fa-solid fa-globe text-text-3 shrink-0"></i>
              <input
                v-model="(profileStore.profile.social_links as Record<string, string>).website"
                aria-label="Your website URL"
                @blur="touched.social_links = true"
                type="url"
                placeholder="yoursite.com"
                class="flex-1 bg-transparent text-text text-sm placeholder-text-3 focus:outline-none min-w-0"
              />
            </label>
          </div>
          <p v-if="touched.social_links && errors.social_links" class="mt-1.5 text-xs text-danger">
            <i class="fa-solid fa-triangle-exclamation mr-1"></i>{{ errors.social_links }}
          </p>
          <p v-else-if="touched.social_links && !errors.social_links" class="mt-1.5 text-xs text-success">
            <i class="fa-solid fa-circle-check mr-1"></i>Link added
          </p>
        </div>

        <!-- Target Market -->
        <div>
          <label for="ob-market" class="block text-sm font-medium text-text-2 mb-1.5">
            Target Market
            <span class="text-danger ml-0.5">*</span>
          </label>
          <div class="relative">
            <select
              id="ob-market"
              v-model="profileStore.profile.target_market"
              @blur="touched.target_market = true"
              :class="['w-full px-4 py-3 bg-surface-2 border rounded-lg text-text focus:outline-none transition appearance-none pr-9', fieldClass(errors.target_market !== '', touched.target_market)]"
            >
              <option value="">Select your target market</option>
              <option value="eu">Europe / EU</option>
              <option value="us">United States</option>
              <option value="global">Global / Remote</option>
              <option value="startups">Startups &amp; Indie</option>
            </select>
            <i class="fa-solid fa-chevron-down absolute right-3 top-1/2 -translate-y-1/2 text-text-3 text-xs pointer-events-none"></i>
          </div>
          <p v-if="touched.target_market && errors.target_market" class="mt-1 text-xs text-danger">{{ errors.target_market }}</p>
        </div>

        <!-- Availability -->
        <div>
          <label for="ob-availability" class="block text-sm font-medium text-text-2 mb-1.5">
            Availability
            <span class="text-danger ml-0.5">*</span>
          </label>
          <div class="relative">
            <select
              id="ob-availability"
              v-model="profileStore.profile.availability"
              @blur="touched.availability = true"
              :class="['w-full px-4 py-3 bg-surface-2 border rounded-lg text-text focus:outline-none transition appearance-none pr-9', fieldClass(errors.availability !== '', touched.availability)]"
            >
              <option value="">Select availability</option>
              <option value="full-time">Full-time freelance</option>
              <option value="part-time">Part-time (15-20 hrs/week)</option>
              <option value="sprints">Project sprints (2-4 weeks)</option>
              <option value="flexible">Flexible</option>
            </select>
            <i class="fa-solid fa-chevron-down absolute right-3 top-1/2 -translate-y-1/2 text-text-3 text-xs pointer-events-none"></i>
          </div>
          <p v-if="touched.availability && errors.availability" class="mt-1 text-xs text-danger">{{ errors.availability }}</p>
        </div>

        <!-- Pricing Model (optional) -->
        <div>
          <label for="ob-pricing" class="block text-sm font-medium text-text-2 mb-1.5">
            Pricing Model
            <span class="ml-2 text-xs text-text-3 font-normal">optional</span>
          </label>
          <div class="relative">
            <select
              id="ob-pricing"
              v-model="profileStore.profile.pricing_model"
              class="w-full px-4 py-3 bg-surface-2 border border-border rounded-lg text-text focus:outline-none focus:border-brand transition appearance-none pr-9"
            >
              <option value="">Select pricing model</option>
              <option value="hourly">Hourly</option>
              <option value="project">Project-based</option>
              <option value="retainer">Monthly retainer</option>
              <option value="mixed">Mixed</option>
            </select>
            <i class="fa-solid fa-chevron-down absolute right-3 top-1/2 -translate-y-1/2 text-text-3 text-xs pointer-events-none"></i>
          </div>
        </div>

        <div class="flex gap-3">
          <button @click="prevStep" class="flex-1 py-3 bg-surface-2 hover:bg-surface-3 text-text font-semibold rounded-lg cursor-pointer border-0 transition">
            <i class="fa-solid fa-arrow-left mr-2"></i>Back
          </button>
          <button
            @click="nextStep"
            :disabled="saving"
            class="flex-1 py-3 bg-brand hover:bg-brand-dark text-white font-semibold rounded-lg cursor-pointer border-0 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <i v-if="saving" class="fa-solid fa-spinner fa-spin mr-2"></i>
            {{ saving ? 'Saving...' : 'Save & Go to Workspace' }}
            <i v-if="!saving" class="fa-solid fa-rocket ml-2"></i>
          </button>
        </div>
        <p v-if="saveError" role="alert" class="mt-3 text-sm text-danger text-center">{{ saveError }}</p>
      </div>
    </Transition>

    </template>
  </main>
</template>

<style scoped>
/* Slide transition between steps */
.slide-enter-active,
.slide-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.slide-enter-from {
  opacity: 0;
  transform: translateX(20px);
}
.slide-leave-to {
  opacity: 0;
  transform: translateX(-20px);
}
@media (prefers-reduced-motion: reduce) {
  .slide-enter-from,
  .slide-leave-to {
    transform: none;
  }
}
</style>
