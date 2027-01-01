<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { track } from '@/lib/analytics'
import ShareBar from '@/components/ShareBar.vue'
import HeroArt from '@/components/landing/HeroArt.vue'
import StepArt from '@/components/landing/StepArt.vue'
import PlanArt from '@/components/landing/PlanArt.vue'
import '@/components/landing/warm.css'
import { savePendingImportUrl } from '@/lib/pending-import'
import { LANDING_FAQS, type LandingFaq } from '@/content/landing-faqs'
import { LANDING_GUIDES } from '@/content/landing-guides'

const router = useRouter()
const auth = useAuthStore()

// Hero: paste portfolio URL → sign in → onboarding auto-imports it
const heroUrl = ref('')

function startWithUrl() {
  const url = heroUrl.value.trim()
  if (!url) return getStarted('hero_empty_url')
  track('hero_url_submit')
  savePendingImportUrl(url)
  router.push(auth.isLoggedIn ? '/onboarding' : { path: '/login', query: { redirect: '/onboarding' } })
}

// Pricing cards: keep the chosen plan through sign-in and open its checkout (/upgrade/:plan)
const CHECKOUT_SOURCES: Record<string, string> = {
  pricing_pro: '/upgrade/pro',
  pricing_lifetime: '/upgrade/lifetime',
}

function getStarted(source: string = 'unknown') {
  track('cta_click', { source })
  const checkoutPath = CHECKOUT_SOURCES[source]
  if (checkoutPath) {
    // The router guard sends signed-out visitors to /login?redirect=<checkoutPath>
    router.push(checkoutPath)
    return
  }
  if (auth.isLoggedIn) {
    router.push('/dashboard')
  } else {
    router.push('/login')
  }
}

const features = [
  {
    icon: 'fa-brands fa-linkedin',
    title: 'LinkedIn Posts',
    desc: 'AI writes 7 engaging posts that establish your expertise and attract clients. Schedule 3x/week.',
    preview: [
      '🚀 Just shipped a real-time analytics dashboard...',
      '💡 3 things I learned building SaaS for clients...',
      '🔥 How I landed a $12k contract from a cold DM...',
    ],
    badge: null,
  },
  {
    icon: 'fa-solid fa-envelope-open-text',
    title: 'Outreach Templates',
    desc: '6 templates — cold DMs and emails, a warm intro, a LinkedIn follow-up and a platform reply. Personalized to your profile.',
    preview: [
      'Subject: Quick question about [Company] stack',
      'Hi Alex, I noticed you\'re scaling your...',
      '...I\'ve helped 3 similar teams cut infra costs by 40%.',
    ],
    badge: null,
  },
  {
    icon: 'fa-brands fa-dev',
    title: 'Dev.to Articles',
    desc: 'A case study article from your strongest project, Dev.to tags included. Technical depth that attracts hiring managers.',
    preview: [
      'How I Built a Real-Time Dashboard in 48 Hours',
      'TypeScript Tips That Saved My Client $8k/mo',
      'Migrating a Legacy API: Lessons Learned',
    ],
    badge: '600-900 words',
  },
  {
    icon: 'fa-solid fa-id-card',
    title: 'Platform Profiles',
    desc: 'Reusable profile text for Toptal, Arc.dev, freelance.nl and similar platforms.',
    preview: [
      'Short bio (100 words)',
      'Full bio (300 words)',
      'Skills, availability, rate',
    ],
    badge: '5 parts',
  },
  {
    icon: 'fa-solid fa-file-code',
    title: 'Portfolio Page',
    desc: 'Copy for a complete /hire page: headline, services with price ranges, case studies, process and call to action.',
    preview: [
      'Services & price ranges',
      'Case studies',
      'Process + CTA',
    ],
    badge: null,
  },
  {
    icon: 'fa-solid fa-bullhorn',
    title: 'Elevator Pitch',
    desc: 'Your 30-second pitch, X bio, LinkedIn headline, email signature, GitHub README and one-liner — all consistent.',
    preview: [
      '30-sec verbal pitch',
      'Twitter / X bio',
      'LinkedIn headline',
    ],
    badge: '6 formats',
  },
]

const steps = [
  { num: '1', title: 'Show us your work', desc: 'Paste your portfolio or GitHub link, or fill in a few fields. About 5 minutes.' },
  { num: '2', title: 'We write the drafts', desc: 'LinkedIn posts, an article, outreach templates and profile text, all about you.' },
  { num: '3', title: 'You make it yours', desc: 'Read, tweak, copy and publish wherever you like. Nothing is ever posted or sent for you.' },
]

// "How paying works" under the plans (matches create-checkout and the terms)
const paySteps = [
  { icon: 'fa-brands fa-google', title: '1. Sign in', desc: 'Pick a paid plan and sign in with your Google account.' },
  { icon: 'fa-solid fa-lock', title: '2. Pay safely', desc: 'You pay in US dollars on the secure checkout page of Stripe.' },
  { icon: 'fa-solid fa-envelope', title: '3. Cancel or refund', desc: 'Email dev@dizid.com to cancel Pro. For a full refund, email within 7 days of a payment.' },
]

// FAQ accordion state (questions and answers live in src/content/landing-faqs.ts,
// shared with the prerender's FAQPage JSON-LD)
interface FaqItem extends LandingFaq {
  open: boolean
}

const faqs = ref<FaqItem[]>(LANDING_FAQS.map((faq) => ({ ...faq, open: false })))

function toggleFaq(index: number) {
  faqs.value[index].open = !faqs.value[index].open
}
</script>

<template>
  <div class="warm min-h-screen">

    <!-- ─── Nav ─────────────────────────────────────────────── -->
    <nav class="fixed top-0 inset-x-0 z-50 border-b border-border bg-bg/80 backdrop-blur-lg">
      <div class="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
        <div class="flex items-center gap-2 text-lg font-bold">
          <i class="fa-solid fa-rocket text-brand-light"></i>
          <span>Client<span class="text-brand-light">Pilot</span></span>
        </div>
        <div class="flex items-center gap-4 sm:gap-6">
          <a href="#features" class="text-sm text-text-2 hover:text-text no-underline transition hidden sm:block">Features</a>
          <a href="#pricing" class="text-sm text-text-2 hover:text-text no-underline transition hidden sm:block">Pricing</a>
          <button
            @click="getStarted('nav')"
            class="px-4 py-2 text-sm font-semibold bg-brand hover:bg-brand-dark text-white rounded-lg cursor-pointer border-0 transition"
          >
            {{ auth.isLoggedIn ? 'Dashboard' : 'Try it free' }}
          </button>
        </div>
      </div>
    </nav>

    <!-- main landmark: screen readers can jump past the nav to the content (T-0636) -->
    <main>
    <!-- ─── Hero ─────────────────────────────────────────────── -->
    <section class="pt-32 pb-16 px-4 sm:px-6 text-center relative overflow-hidden">
      <!-- Background glow -->
      <div class="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[600px] bg-brand/5 rounded-full blur-[120px] pointer-events-none"></div>

      <div class="relative max-w-6xl mx-auto grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-10 items-center" style="animation: rise-up 0.8s ease both">
      <div class="min-w-0">
        <div class="inline-flex items-center gap-2 px-4 py-1.5 bg-brand/10 border border-brand/20 rounded-full text-brand-light text-sm font-medium mb-8">
          <i class="fa-solid fa-hand-sparkles"></i>
          A friendly writing helper for freelance developers
        </div>

        <h1 class="text-3xl min-[360px]:text-4xl sm:text-5xl lg:text-[2.75rem] font-extrabold leading-tight text-balance mb-6">
          No more staring at a blank post&nbsp;box.<br />
          <span class="text-gradient">Your work already says plenty.</span>
        </h1>

        <p class="text-lg sm:text-xl text-text-2 max-w-2xl mx-auto mb-8 leading-relaxed">
          ClientPilot turns the projects you've already built into LinkedIn posts, outreach
          templates and profile copy, so telling clients about your work gets much easier.
        </p>

        <form @submit.prevent="startWithUrl" class="max-w-xl mx-auto mb-4 flex flex-col sm:flex-row gap-3">
          <div class="flex-1 flex items-center gap-2 bg-surface border border-border-2 rounded-xl px-4 py-3.5 focus-within:border-brand transition">
            <i class="fa-solid fa-globe text-text-3 shrink-0"></i>
            <input
              v-model="heroUrl"
              type="text"
              inputmode="url"
              autocapitalize="off"
              aria-label="Your portfolio or GitHub URL"
              placeholder="yourportfolio.com"
              class="flex-1 bg-transparent text-text placeholder-text-3 focus:outline-none min-w-0 text-base"
            />
          </div>
          <button
            type="submit"
            class="btn-glow px-6 py-3.5 text-base font-bold bg-brand hover:bg-brand-dark text-white rounded-xl cursor-pointer border-0 transition shadow-lg shadow-brand/20 whitespace-nowrap"
          >
            <i class="fa-solid fa-wand-magic-sparkles mr-2"></i>Build my profile
          </button>
        </form>

        <p class="text-sm text-text-2 mb-2 font-semibold">
          First generation free, no card needed. After that $9 a month or $69 once.
        </p>
        <p class="text-sm text-text-3 mb-8">
          <button type="button" @click="getStarted('hero_no_portfolio')" class="text-brand-light hover:underline bg-transparent border-0 px-0 py-1 -my-1 cursor-pointer text-sm">No portfolio? No worries, start anyway</button>
          ·
          <a href="#demo" class="text-brand-light hover:underline no-underline">See an example</a>
        </p>

        <p class="text-sm text-text-3">
          Built by a dev who shipped 20+ products and landed freelance clients with this exact system.
        </p>
      </div>
      <HeroArt class="w-full max-w-xs sm:max-w-sm lg:max-w-md h-auto mx-auto" />
      </div>
    </section>

    <!-- ─── Facts Bar (only true, checkable claims) ──────────────────────────────────── -->
    <section class="py-5 px-4 sm:px-6 border-y border-border bg-surface/30">
      <div class="max-w-3xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-10 text-sm text-text-3">
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-gift text-brand-light/60 text-base"></i>
          <span>Try it once for free, no card</span>
        </div>
        <div class="hidden sm:block w-px h-4 bg-border-2"></div>
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-layer-group text-brand-light/60 text-base"></i>
          <span>6 kinds of drafts in one click</span>
        </div>
        <div class="hidden sm:block w-px h-4 bg-border-2"></div>
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-pen-to-square text-brand-light/60 text-base"></i>
          <span>Change any word, copy with one click</span>
        </div>
      </div>
    </section>

    <!-- ─── How It Works ─────────────────────────────────────── -->
    <section class="py-20 px-4 sm:px-6 border-b border-border">
      <div class="max-w-4xl mx-auto text-center mb-16">
        <h2 class="text-3xl font-bold mb-4">From your work to ready words in 3 steps</h2>
        <p class="text-text-2">A few minutes from you, and the blank page is gone.</p>
      </div>

      <div class="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8 relative">
        <div v-for="step in steps" :key="step.num" class="text-center">
          <StepArt :step="step.num" class="w-24 h-24 mx-auto mb-4" />
          <h3 class="text-lg font-semibold mb-2">{{ step.title }}</h3>
          <p class="text-sm text-text-2">{{ step.desc }}</p>
        </div>
      </div>
    </section>

    <!-- ─── Live Demo (Before / After) ───────────────────────── -->
    <!-- -scroll-mt-18: cancels html's scroll-padding-top (style.css) so "See it in action"
         lands where it always did (T-0636) -->
    <section id="demo" class="-scroll-mt-18 py-20 px-4 sm:px-6 border-b border-border bg-surface/30">
      <div class="max-w-5xl mx-auto">
        <div class="text-center mb-12">
          <div class="inline-flex items-center gap-2 px-4 py-1.5 bg-accent/10 border border-accent/20 rounded-full text-accent-light text-sm font-medium mb-4">
            <i class="fa-solid fa-wand-magic-sparkles"></i>
            An example
          </div>
          <h2 class="text-3xl font-bold mb-4">A few lines in, friendly drafts out</h2>
          <p class="text-text-2">Meet Jordan, our made-up developer. Here is the kind of thing ClientPilot writes for them.</p>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">

          <!-- Left: Profile Input Card -->
          <div class="bg-surface border border-border rounded-2xl overflow-hidden" style="animation: fade-up 0.6s ease both">
            <div class="flex items-center gap-2 px-4 py-3 border-b border-border bg-surface-2/50">
              <div class="w-3 h-3 rounded-full bg-danger/70"></div>
              <div class="w-3 h-3 rounded-full bg-accent/70"></div>
              <div class="w-3 h-3 rounded-full bg-success/70"></div>
              <span class="ml-2 text-xs text-text-3 font-mono">your-profile.json</span>
            </div>
            <div class="p-6 space-y-5">
              <div class="flex items-center gap-4">
                <div class="w-14 h-14 rounded-full bg-brand/20 flex items-center justify-center text-brand-light text-xl font-bold shrink-0">
                  JS
                </div>
                <div>
                  <p class="font-semibold text-text">Jordan Smith</p>
                  <p class="text-sm text-text-3">Full-Stack Developer · 6 yrs exp</p>
                </div>
              </div>

              <div>
                <p class="text-xs font-semibold text-text-3 uppercase tracking-wider mb-2">Headline</p>
                <p class="text-sm text-text-2 leading-relaxed bg-surface-2 rounded-lg px-3 py-2">
                  I build scalable SaaS products for B2B startups — React, Node.js, PostgreSQL.
                </p>
              </div>

              <div>
                <p class="text-xs font-semibold text-text-3 uppercase tracking-wider mb-2">Skills</p>
                <div class="flex flex-wrap gap-2">
                  <span v-for="skill in ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'AWS', 'Stripe']" :key="skill"
                    class="px-2.5 py-1 bg-brand/10 text-brand-light text-xs rounded-md font-medium">
                    {{ skill }}
                  </span>
                </div>
              </div>

              <div>
                <p class="text-xs font-semibold text-text-3 uppercase tracking-wider mb-2">Recent Project</p>
                <p class="text-sm text-text-2 leading-relaxed bg-surface-2 rounded-lg px-3 py-2">
                  Built real-time analytics dashboard for a fintech startup. Cut reporting time by 80%. Used React, Recharts, and a Postgres event pipeline.
                </p>
              </div>
            </div>
          </div>

          <!-- Arrow separator -->
          <div class="hidden lg:flex flex-col items-center justify-center absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
          </div>

          <!-- Right: Generated Output Card -->
          <div class="bg-surface border border-brand/30 rounded-2xl overflow-hidden shadow-lg shadow-brand/10" style="animation: fade-up 0.6s 0.2s ease both; opacity: 0; animation-fill-mode: forwards">
            <div class="flex items-center gap-2 px-4 py-3 border-b border-brand/20 bg-brand/5">
              <i class="fa-solid fa-sparkles text-brand-light text-xs"></i>
              <span class="text-xs text-brand-light font-semibold font-mono">ClientPilot — Generated Output</span>
              <span class="ml-auto px-2 py-0.5 bg-success/20 text-success text-xs rounded font-medium">Ready</span>
            </div>
            <div class="p-6 space-y-4">

              <!-- LinkedIn snippet -->
              <div class="bg-surface-2 rounded-xl p-4 border border-border">
                <div class="flex items-center gap-2 mb-3">
                  <i class="fa-brands fa-linkedin text-brand-light text-sm"></i>
                  <span class="text-xs font-semibold text-text-2">LinkedIn Post #1</span>
                </div>
                <p class="text-sm text-text leading-relaxed">
                  I just helped a fintech startup cut their reporting time by 80%.<br />
                  <span class="text-text-2">Here's the architecture decision that made it possible — and why most devs skip it...</span>
                </p>
                <p class="mt-3 text-xs text-text-3">A draft, yours to change.</p>
              </div>

              <!-- Outreach snippet -->
              <div class="bg-surface-2 rounded-xl p-4 border border-border">
                <div class="flex items-center gap-2 mb-3">
                  <i class="fa-solid fa-envelope-open-text text-accent text-sm"></i>
                  <span class="text-xs font-semibold text-text-2">Cold Outreach Template</span>
                </div>
                <p class="text-sm text-text-2 font-mono leading-relaxed">
                  <span class="text-text-3">Subject:</span> Quick question about [Company]'s data stack<br />
                  <span class="text-text-3">Hi [Name],</span> I noticed [Company] is scaling fast — I built a real-time pipeline for a similar fintech that cut infra costs by 40%...
                </p>
              </div>

              <!-- Badges row -->
              <div class="flex flex-wrap gap-2 pt-1">
                <span class="px-2.5 py-1 bg-surface-3/50 text-text-3 text-xs rounded-md">+ 6 more LinkedIn posts</span>
                <span class="px-2.5 py-1 bg-surface-3/50 text-text-3 text-xs rounded-md">+ 5 more outreach templates</span>
                <span class="px-2.5 py-1 bg-surface-3/50 text-text-3 text-xs rounded-md">+ Dev.to article</span>
                <span class="px-2.5 py-1 bg-surface-3/50 text-text-3 text-xs rounded-md">+ Platform profile text</span>
              </div>
            </div>
          </div>

        </div>

        <!-- CTA below demo -->
        <div class="text-center mt-10">
          <button
            @click="getStarted('demo')"
            class="px-7 py-3.5 text-sm font-bold bg-brand hover:bg-brand-dark text-white rounded-xl cursor-pointer border-0 transition shadow-lg shadow-brand/20"
          >
            <i class="fa-solid fa-bolt mr-2"></i>
            Write mine, the first one is free
          </button>
        </div>
      </div>
    </section>

    <!-- ─── Features ─────────────────────────────────────────── -->
    <section id="features" class="-scroll-mt-18 py-20 px-4 sm:px-6 border-b border-border">
      <div class="max-w-5xl mx-auto text-center mb-16">
        <h2 class="text-3xl font-bold mb-4">Everything to help you say hello to clients</h2>
        <p class="text-text-2">One profile gives you all of this, written around your skills, projects and market.</p>
      </div>

      <div class="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        <div
          v-for="feature in features"
          :key="feature.title"
          class="bg-surface border border-border rounded-xl p-5 hover:border-brand/40 hover:bg-surface/80 transition-all group flex flex-col gap-4"
        >
          <!-- Header -->
          <div class="flex items-start gap-3">
            <div class="w-10 h-10 rounded-lg bg-brand/10 flex items-center justify-center text-brand-light text-lg shrink-0 group-hover:bg-brand/20 transition">
              <i :class="feature.icon"></i>
            </div>
            <div>
              <h3 class="text-sm font-semibold leading-tight">{{ feature.title }}</h3>
              <p class="text-xs text-text-3 mt-1 leading-relaxed">{{ feature.desc }}</p>
            </div>
          </div>

          <!-- Mock preview -->
          <div class="bg-surface-2 rounded-lg p-3 border border-border mt-auto">
            <div v-if="feature.badge" class="mb-2">
              <span class="px-2 py-0.5 bg-brand/15 text-brand-light text-xs rounded font-medium">
                {{ feature.badge }}
              </span>
            </div>
            <ul class="space-y-1.5">
              <li
                v-for="line in feature.preview"
                :key="line"
                class="flex items-center gap-2 text-xs text-text-3"
              >
                <span class="w-1 h-1 rounded-full bg-brand/40 shrink-0"></span>
                {{ line }}
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- ─── Pricing ───────────────────────────────────────────── -->
    <section id="pricing" class="-scroll-mt-18 py-20 px-4 sm:px-6 border-b border-border bg-surface/20">
      <div class="max-w-4xl mx-auto text-center mb-16">
        <h2 class="text-3xl font-bold mb-4">Fair and simple pricing</h2>
        <p class="text-text-2">Try it free first. Pay only if it helps you.</p>
      </div>

      <div class="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6">

        <!-- Free -->
        <div class="bg-surface border border-border rounded-2xl p-8 flex flex-col">
          <PlanArt plan="free" class="w-16 h-16 mb-4" />
          <h3 class="text-lg font-semibold mb-1">Free</h3>
          <p class="text-text-3 text-sm mb-6">Have a look around, no card needed</p>
          <div class="text-4xl font-bold mb-6">$0</div>
          <ul class="space-y-3 text-sm text-text-2 mb-8 flex-1">
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> 1 free generation</li>
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> See all 6 kinds of drafts</li>
            <li class="flex items-start gap-2"><i class="fa-solid fa-xmark text-text-3 mt-0.5 shrink-0"></i> <span class="text-text-3">Regenerate pieces with your feedback</span></li>
          </ul>
          <button
            @click="getStarted('pricing_free')"
            class="w-full py-3 text-sm font-semibold bg-surface-2 hover:bg-surface-3 text-text rounded-lg cursor-pointer border-0 transition"
          >
            Try it free
          </button>
        </div>

        <!-- Pro -->
        <div class="bg-surface border-2 border-brand rounded-2xl p-8 relative flex flex-col shadow-xl shadow-brand/10">
          <div class="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 bg-brand text-white text-xs font-bold rounded-full whitespace-nowrap">
            MONTHLY
          </div>
          <PlanArt plan="pro" class="w-16 h-16 mb-4" />
          <h3 class="text-lg font-semibold mb-1">Pro</h3>
          <p class="text-text-3 text-sm mb-6">For when you want to keep going</p>
          <div class="text-4xl font-bold mb-1">$9<span class="text-lg text-text-3 font-normal">/mo</span></div>
          <p class="text-xs text-text-3 mb-6">Per month, cancel anytime</p>
          <ul class="space-y-3 text-sm text-text-2 mb-8 flex-1">
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> Unlimited generations (fair use)</li>
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> All content types</li>
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> Regenerate any piece with your feedback</li>
          </ul>
          <button
            @click="getStarted('pricing_pro')"
            class="w-full py-3 text-sm font-bold bg-brand hover:bg-brand-dark text-white rounded-lg cursor-pointer border-0 transition shadow-lg shadow-brand/20"
          >
            Start Pro
          </button>
        </div>

        <!-- Lifetime -->
        <div class="bg-surface border border-border rounded-2xl p-8 relative flex flex-col">
          <div class="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 bg-accent text-black text-xs font-bold rounded-full whitespace-nowrap">
            BEST VALUE
          </div>
          <PlanArt plan="lifetime" class="w-16 h-16 mb-4" />
          <h3 class="text-lg font-semibold mb-1">Lifetime</h3>
          <p class="text-text-3 text-sm mb-6">Pay once and you're done</p>
          <div class="text-4xl font-bold mb-1">$69</div>
          <p class="text-xs text-text-3 mb-6">Once, for as long as we run ClientPilot</p>
          <ul class="space-y-3 text-sm text-text-2 mb-8 flex-1">
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> Everything in Pro</li>
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> Lifetime updates</li>
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> No recurring fees</li>
            <li class="flex items-start gap-2"><i class="fa-solid fa-check text-success mt-0.5 shrink-0"></i> Priority support</li>
          </ul>
          <button
            @click="getStarted('pricing_lifetime')"
            class="w-full py-3 text-sm font-semibold bg-accent/20 hover:bg-accent/30 text-accent-light rounded-lg cursor-pointer border border-accent/30 transition"
          >
            Get Lifetime Access
          </button>
        </div>

      </div>

      <div class="max-w-4xl mx-auto mt-10 bg-surface-2 border border-border rounded-2xl p-6 sm:p-8">
        <h3 class="text-lg font-semibold mb-5 text-center">How paying works</h3>
        <ol class="grid grid-cols-1 md:grid-cols-3 gap-6 list-none p-0 m-0">
          <li v-for="item in paySteps" :key="item.title" class="text-center">
            <i :class="item.icon" class="text-brand-light text-xl" aria-hidden="true"></i>
            <p class="text-sm font-semibold mt-2 mb-1">{{ item.title }}</p>
            <p class="text-sm text-text-2">{{ item.desc }}</p>
          </li>
        </ol>
      </div>
    </section>

    <!-- ─── FAQ ──────────────────────────────────────────────── -->
    <section class="py-20 px-4 sm:px-6 border-b border-border">
      <div class="max-w-2xl mx-auto">
        <div class="text-center mb-12">
          <h2 class="text-3xl font-bold mb-4">Good questions</h2>
          <p class="text-text-2">Still wondering about something? Email <a href="mailto:dev@dizid.com" class="text-brand-light underline underline-offset-2">dev@dizid.com</a>, we are happy to help.</p>
        </div>

        <div class="space-y-3">
          <div
            v-for="(faq, index) in faqs"
            :key="index"
            class="bg-surface border rounded-xl overflow-hidden transition-all"
            :class="faq.open ? 'border-brand/30' : 'border-border'"
          >
            <!-- Question row -->
            <button
              @click="toggleFaq(index)"
              class="w-full flex items-center justify-between gap-4 px-5 py-4 text-left bg-transparent border-0 cursor-pointer group"
            >
              <span class="text-sm font-semibold text-text group-hover:text-brand-light transition">
                {{ faq.q }}
              </span>
              <i
                class="fa-solid fa-chevron-down text-text-3 text-xs shrink-0 transition-transform duration-300"
                :class="faq.open ? 'rotate-180 text-brand-light' : ''"
              ></i>
            </button>

            <!-- Answer (v-show, not v-if: the prerendered HTML keeps every answer for crawlers) -->
            <div
              v-show="faq.open"
              class="px-5 pb-5"
              style="animation: fade-up 0.2s ease both"
            >
              <div class="h-px bg-border mb-4"></div>
              <p class="text-sm text-text-2 leading-relaxed">{{ faq.a }}</p>
            </div>
          </div>
        </div>

        <!-- Internal links to the blog (T-1187) -->
        <nav aria-labelledby="guides-heading" class="mt-12">
          <h3 id="guides-heading" class="text-sm font-semibold text-text mb-2">Guides for freelance developers</h3>
          <ul class="text-sm">
            <li v-for="guide in LANDING_GUIDES" :key="guide.slug">
              <a :href="`/blog/${guide.slug}`" class="inline-block py-1.5 text-brand-light underline underline-offset-2">{{ guide.title }}</a>
            </li>
          </ul>
        </nav>
      </div>
    </section>

    <!-- ─── Final CTA ─────────────────────────────────────────── -->
    <section class="py-24 px-4 sm:px-6 text-center relative overflow-hidden">
      <!-- Glow behind CTA -->
      <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div class="w-[600px] h-[400px] bg-brand/5 rounded-full blur-[100px]"></div>
      </div>

      <div class="relative max-w-2xl mx-auto">
        <div class="inline-flex items-center gap-2 px-4 py-1.5 bg-success/10 border border-success/20 rounded-full text-success-light text-sm font-medium mb-6">
          <i class="fa-solid fa-circle-check"></i>
          Free to try, no card needed
        </div>
        <h2 class="text-3xl sm:text-4xl font-extrabold mb-4">
          Your next client might be one friendly hello away
        </h2>
        <p class="text-text-2 mb-10 text-lg">
          About 5 minutes to set up. Then you have drafts ready to read, tweak and share.
        </p>
        <button
          @click="getStarted('final_cta')"
          class="btn-glow px-10 py-4 text-base font-bold bg-brand hover:bg-brand-dark text-white rounded-xl cursor-pointer border-0 transition shadow-xl shadow-brand/25"
        >
          <i class="fa-solid fa-rocket mr-2"></i>
          Try it free
        </button>

        <!-- Share bar (share-bar--001); neutral text from the DeepSeek
             viral-hooks list (T-0839). url = the canonical address in
             index.html: change both together when clientpilot.dizid.com
             becomes the main address (PR #1). -->
        <ShareBar
          class="mt-12 text-text-2"
          url="https://clientpilot.dev/"
          title="ClientPilot"
          text="ClientPilot turns a pasted portfolio into LinkedIn posts, outreach templates and profile copy. $9/mo, or $69 lifetime. Not a CRM."
          heading="Share ClientPilot"
        />
      </div>
    </section>

    </main>

    <!-- ─── Footer ────────────────────────────────────────────── -->
    <footer class="py-10 px-4 sm:px-6 border-t border-border">
      <div class="max-w-5xl mx-auto">
        <div class="flex flex-col sm:flex-row items-center justify-between gap-6">

          <!-- Brand -->
          <div class="flex items-center gap-2 text-base font-semibold">
            <i class="fa-solid fa-rocket text-brand-light"></i>
            <span>Client<span class="text-brand-light">Pilot</span></span>
          </div>

          <!-- Links -->
          <nav class="flex flex-wrap items-center justify-center gap-5 text-sm text-text-3">
            <a href="#features" class="hover:text-text no-underline transition py-1 -my-1">Features</a>
            <a href="#pricing" class="hover:text-text no-underline transition py-1 -my-1">Pricing</a>
            <a href="/blog" class="hover:text-text no-underline transition py-1 -my-1">Blog</a>
            <a href="/privacy" class="hover:text-text no-underline transition py-1 -my-1">Privacy</a>
            <a href="/terms" class="hover:text-text no-underline transition py-1 -my-1">Terms</a>
            <a href="https://github.com/dizid/clientpilot" target="_blank" rel="noopener noreferrer" class="hover:text-text no-underline transition py-1 -my-1">
              <i class="fa-brands fa-github mr-1"></i>GitHub
            </a>
            <a href="https://x.com/dizid" target="_blank" rel="noopener noreferrer" class="hover:text-text no-underline transition py-1 -my-1">
              <i class="fa-brands fa-x-twitter mr-1"></i>Twitter
            </a>
          </nav>

        </div>

        <div class="mt-8 pt-6 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-text-3">
          <p>
            Built by <a href="https://dizid.com" target="_blank" class="text-brand-light underline underline-offset-2">Dizid</a>
            &mdash; made with care for freelancers.
          </p>
          <div class="flex items-center gap-2 px-3 py-1.5 bg-surface-2 rounded-full border border-border">
            <i class="fa-solid fa-microchip text-brand-light/60 text-xs"></i>
            <span>Built with Claude AI</span>
          </div>
        </div>
      </div>
    </footer>

  </div>
</template>
