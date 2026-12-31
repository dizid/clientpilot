import { describe, it, expect } from 'vitest'
import { signInErrorMessage } from '../sign-in-error'

describe('signInErrorMessage', () => {
  it('shows nothing when the visitor closes the Google window', () => {
    expect(signInErrorMessage({ code: 'auth/popup-closed-by-user' })).toBe('')
    expect(signInErrorMessage({ code: 'auth/cancelled-popup-request' })).toBe('')
  })

  it('explains a blocked pop-up and a network failure in plain words', () => {
    expect(signInErrorMessage({ code: 'auth/popup-blocked' })).toMatch(/allow pop-ups/i)
    expect(signInErrorMessage({ code: 'auth/network-request-failed' })).toMatch(/connection/i)
  })

  it('never shows the raw Firebase text', () => {
    const raw = Object.assign(new Error('Firebase: Error (auth/internal-error).'), { code: 'auth/internal-error' })
    expect(signInErrorMessage(raw)).toBe('Sign in failed. Please try again.')
    expect(signInErrorMessage(undefined)).toBe('Sign in failed. Please try again.')
  })
})
