<script setup lang="ts">
import { computed } from 'vue'
import { useContentStore } from '@/stores/content'
import { useAuthStore } from '@/stores/auth'
import { useToastStore } from '@/stores/toast'
import { track } from '@/lib/analytics'
import type { WriterConfig } from '@/lib/writers'

const props = defineProps<{ writer: WriterConfig }>()

const content = useContentStore()
const auth = useAuthStore()
const toast = useToastStore()

// The typed text lives in the store, so it is still there after switching tabs
content.writerDrafts[props.writer.type] ??= Object.fromEntries(
  props.writer.fields.map((f) => [f.key, f.options?.[0]?.value ?? ''])
)
// Read back from the store: the value returned by ??= is the plain object, which Vue can't track
const draft = content.writerDrafts[props.writer.type]!

const busy = computed(() => !!content.writing[props.writer.type])
const allowed = computed(() => auth.isPro || auth.canGenerate)
const complete = computed(() =>
  props.writer.fields.every((f) => (draft[f.key] ?? '').trim().length >= (f.min ?? 1))
)
const shortField = computed(() =>
  props.writer.fields.find((f) => (f.min ?? 0) > 1 && draft[f.key] && draft[f.key]!.trim().length < f.min!)
)

async function submit() {
  if (!complete.value || busy.value || !allowed.value) return
  // Only the type is tracked, never what the user typed
  track('generate_start', { content_type: props.writer.type })
  if (await content.write(props.writer.type, { ...draft })) {
    track('generate_complete', { content_type: props.writer.type })
    auth.refreshPlan()
    toast.add(`${props.writer.title} written!`, 'success')
  }
}
</script>

<template>
  <form class="bg-surface border border-border rounded-xl p-5 mb-6 space-y-4" @submit.prevent="submit">
    <p class="text-sm text-text-2">{{ writer.blurb }}</p>

    <div v-for="field in writer.fields" :key="field.key">
      <label :for="`writer-${field.key}`" class="block text-sm font-medium text-text-2 mb-1.5">{{ field.label }}</label>
      <textarea
        v-if="field.kind === 'textarea'"
        :id="`writer-${field.key}`"
        v-model="draft[field.key]"
        :rows="field.rows ?? 4"
        :maxlength="field.max"
        :placeholder="field.placeholder"
        class="w-full bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text text-base sm:text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
      ></textarea>
      <select
        v-else-if="field.kind === 'select'"
        :id="`writer-${field.key}`"
        v-model="draft[field.key]"
        class="w-full bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text text-base sm:text-sm focus:outline-none focus:border-brand transition cursor-pointer"
      >
        <option v-for="o in field.options" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
      <input
        v-else
        :id="`writer-${field.key}`"
        v-model="draft[field.key]"
        :type="field.kind"
        :maxlength="field.max"
        :placeholder="field.placeholder"
        class="w-full min-w-0 bg-surface-2 border border-border rounded-lg px-3 py-2.5 text-text text-base sm:text-sm placeholder-text-3 focus:outline-none focus:border-brand transition"
      />
    </div>

    <p v-if="shortField" class="text-xs text-text-3">
      {{ shortField.label }}: add a bit more (at least {{ shortField.min }} characters).
    </p>
    <p v-if="content.writerErrors[writer.type]" role="alert" class="text-sm text-danger">
      {{ content.writerErrors[writer.type] }}
    </p>

    <template v-if="allowed || busy">
      <button
        type="submit"
        :disabled="busy || !complete"
        class="w-full sm:w-auto px-6 py-3 bg-brand hover:bg-brand-dark disabled:opacity-50 text-white font-semibold rounded-xl cursor-pointer border-0 transition"
      >
        <i :class="busy ? 'fa-solid fa-spinner fa-spin' : writer.icon" class="mr-2"></i>
        {{ busy ? 'Writing…' : writer.button }}
      </button>
      <p class="text-xs text-text-3">
        {{ writer.note }}
        <span v-if="!auth.isPro">This uses your free generation.</span>
      </p>
    </template>
    <p v-else class="text-sm text-text-2">
      Your free generation is used.
      <router-link to="/upgrade/pro" class="text-brand-light">Upgrade to Pro</router-link>
      for unlimited writing.
    </p>
  </form>
</template>
