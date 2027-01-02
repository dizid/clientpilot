import { createRouter, createMemoryHistory, createWebHistory } from 'vue-router'
import { watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { trackPageView } from '@/lib/analytics'
import { trackCheckoutSuccess } from '@/lib/checkout-tracking'
import LandingView from '@/views/LandingView.vue'

const router = createRouter({
  // Memory history during the build-time prerender (src/entry-server.ts runs in Node)
  history: import.meta.env.SSR ? createMemoryHistory() : createWebHistory(),
  routes: [
    { path: '/', name: 'landing', component: LandingView },
    // Public legal pages (linked from the landing footer and the login card; prerendered)
    { path: '/privacy', name: 'privacy', component: () => import('@/views/PrivacyView.vue') },
    { path: '/terms', name: 'terms', component: () => import('@/views/TermsView.vue') },
    // Public blog (posts live in src/content/posts; prerendered)
    { path: '/blog', name: 'blog', component: () => import('@/views/BlogIndexView.vue') },
    { path: '/blog/:slug', name: 'blog-post', component: () => import('@/views/BlogPostView.vue') },
    // Public free tool, no login (T-1280; prerendered)
    { path: '/free-headline-generator', name: 'headline-generator', component: () => import('@/views/HeadlineGeneratorView.vue') },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
    {
      path: '/onboarding',
      name: 'onboarding',
      component: () => import('@/views/OnboardingView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/workspace',
      name: 'workspace',
      component: () => import('@/views/WorkspaceView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/generate',
      name: 'generate',
      component: () => import('@/views/GenerateView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
      meta: { requiresAuth: true }
    },
    // Pricing buttons on the landing page: sign in, then straight to Stripe Checkout
    {
      path: '/upgrade/:plan',
      name: 'upgrade',
      component: () => import('@/views/UpgradeView.vue'),
      meta: { requiresAuth: true }
    },
    // Backward compatibility redirects
    { path: '/dashboard', redirect: '/workspace' },
    { path: '/content/:type', redirect: '/workspace' },
    // 404 catch-all
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ],
  scrollBehavior() {
    return { top: 0 }
  }
})

router.beforeEach(async (to, from) => {
  if (!to.meta.requiresAuth) return

  const auth = useAuthStore()
  // Pages behind login need the login check now (public pages start it when idle, App.vue)
  auth.init()

  // Wait for the initial Firebase auth check before deciding (avoids a flash of /login).
  if (auth.loading) {
    await new Promise<void>((resolve) => {
      const unwatch = watch(
        () => auth.loading,
        (l) => {
          if (!l) {
            unwatch()
            resolve()
          }
        }
      )
    })
  }

  if (!auth.user) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }

  // Force users without a profile through onboarding before they can hit /generate etc.
  // Exception: a buyer from the pricing buttons may pay first (Stripe returns them to the app).
  if (!auth.hasProfile && to.name !== 'onboarding' && to.name !== 'upgrade') {
    // Paid before setting up a profile (pricing button -> /upgrade): Stripe returns them to
    // /dashboard?checkout=success, but WorkspaceView, which counts the purchase, never runs for them.
    if (to.query.checkout === 'success') trackCheckoutSuccess()
    // Already in the setup: stay on the step they're on (the top bar's links did nothing there
    // before the steps got their own address, /onboarding?step=N, T-0636 round 8)
    if (from.name === 'onboarding') return false
    return { name: 'onboarding' }
  }
})

// Track pageviews on every route change
router.afterEach((to) => {
  trackPageView(to.fullPath)
})

export default router
