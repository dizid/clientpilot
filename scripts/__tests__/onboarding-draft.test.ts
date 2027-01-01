// Logging out must not leave the profile draft for the next person on this computer (T-1198)
import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from '@/stores/auth'
import { ONBOARDING_DRAFT_KEY } from '@/lib/onboarding-draft'

const logOut = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/lib/firebase', () => ({ logOut }))

const stored = new Map<string, string>()
beforeEach(() => {
  setActivePinia(createPinia())
  stored.clear()
  vi.stubGlobal('localStorage', { removeItem: (key: string) => stored.delete(key) })
})

it('logging out removes the saved onboarding draft', async () => {
  stored.set(ONBOARDING_DRAFT_KEY, '{"bio":"Anna"}')
  await useAuthStore().logout()
  expect(logOut).toHaveBeenCalled()
  expect(stored.has(ONBOARDING_DRAFT_KEY)).toBe(false)
})
