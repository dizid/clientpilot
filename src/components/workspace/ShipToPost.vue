<script setup lang="ts">
import { ref, computed } from 'vue'
import { useContentStore } from '@/stores/content'
import { useAuthStore } from '@/stores/auth'
import { useToastStore } from '@/stores/toast'
import { apiErrorMessage } from '@/lib/api'
import { track } from '@/lib/analytics'

/**
 * Ship-to-Post box on top of the workspace tab (T-1229): a public link and/or a short
 * note → a LinkedIn update + a client progress note. The result lands in the list
 * below as normal pieces (copy, edit, status, regenerate). Pro and Lifetime only;
 * the server checks the plan too.
 */

const MAX_CHARS = 2000 // same as ship-post.mts

const content = useContentStore()
const auth = useAuthStore()
const toast = useToastStore()

const shipped = ref('')
const writing = ref(false)
const error = ref('')
const warning = ref('')

const canWrite = computed(() => shipped.value.trim().length >= 10 && !writing.value)

async function write() {
  if (!canWrite.value) return
  writing.value = true
  error.value = ''
  warning.value = ''
  track('ship_post_start')
  try {
    warning.value = await content.shipToPost(shipped.value.trim())
    shipped.value = ''
    toast.add('Your update is ready', 'success')
    track('ship_post_complete')
  } catch (e: unknown) {
    error.value = apiErrorMessage(e, 'Could not write your update. Please try again.')
    track('ship_post_failed')
  } finally {
    writing.value = false
  }
}
</script>

<template>
  <div class="bg-surface border border-brand/40 rounded-xl p-5 mb-6">
    <template v-if="auth.isPro">
      <form @submit.prevent="write" class="space-y-3">
        <label for="ship-input" class="block">
          <span class="block text-sm font-medium">What did you ship?</span>
          <span class="block text-xs text-text-3 mt-0.5">
            Paste a public commit, pull request or release link, or write two lines. You get a LinkedIn update and a progress note for your client.
          </span>
        </label>
        <textarea
          id="ship-input"
          v-model="shipped"
          rows="3"
          :maxlength="MAX_CHARS"
          :disabled="writing"
          placeholder="https://github.com/you/project/pull/42&#10;or: Added invoice export, so the bookkeeper no longer retypes orders"
          class="w-full px-4 py-3 bg-surface-2 border border-border rounded-xl text-text text-sm placeholder-text-3 focus:outline-none focus:border-brand transition resize-y disabled:opacity-60"
        ></textarea>

        <p v-if="error" role="alert" class="text-sm text-danger break-words">
          <i class="fa-solid fa-triangle-exclamation mr-1"></i>{{ error }}
        </p>
        <p v-if="warning" role="status" class="text-xs text-text-2">
          <i class="fa-solid fa-circle-info text-accent mr-1.5"></i>{{ warning }}
        </p>

        <div class="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            :disabled="!canWrite"
            class="w-full sm:w-auto px-6 py-3 bg-brand hover:bg-brand-dark text-white text-sm font-semibold rounded-xl cursor-pointer border-0 transition disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <i :class="writing ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-bolt'" class="mr-2"></i>{{ writing ? 'Writing…' : 'Write my update' }}
          </button>
          <p class="text-xs text-text-3 flex-1 min-w-[12rem]">
            Check the facts before you post. The next update copies the tone of the ones you mark as Posted.
          </p>
        </div>
      </form>
    </template>

    <template v-else>
      <h2 class="text-sm font-medium">Turn what you shipped into a post</h2>
      <p class="text-xs text-text-3 mt-1 mb-4">
        Paste a commit, pull request or release link and get a LinkedIn update and a progress note for your client. Included in Pro and Lifetime.
      </p>
      <router-link
        to="/upgrade/pro"
        class="inline-block px-5 py-2.5 bg-brand hover:bg-brand-dark text-white text-sm font-semibold rounded-xl no-underline transition"
      >
        Upgrade to Pro
      </router-link>
    </template>
  </div>
</template>
