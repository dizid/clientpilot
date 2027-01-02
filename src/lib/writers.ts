// Writers: forms for content made from what the user types in. The prompts and the
// server-side checks live in netlify/functions/lib/writers.mts (same type names).

export interface WriterField {
  key: string
  label: string
  kind: 'textarea' | 'text' | 'date' | 'select'
  placeholder?: string
  min?: number
  max?: number
  rows?: number
  options?: Array<{ value: string; label: string }>
}

export interface WriterConfig {
  type: string
  icon: string
  label: string
  shortLabel: string
  title: string
  blurb: string
  button: string
  note?: string
  fields: WriterField[]
}

export const WRITERS: WriterConfig[] = [
  {
    type: 'job_proposal',
    icon: 'fa-solid fa-file-signature',
    label: 'Job proposal',
    shortLabel: 'Proposal',
    title: 'Job proposal & follow-ups',
    blurb: 'Paste a job post, get a short proposal, 3 questions to ask and 3 kind follow-ups.',
    button: 'Write my proposal',
    note: 'Check the [brackets] and every claim before you send it.',
    fields: [
      {
        key: 'job_text',
        label: 'The job post',
        kind: 'textarea',
        placeholder: 'Paste the whole job post here',
        min: 80,
        max: 5000,
        rows: 8,
      },
    ],
  },
]

export const getWriter = (type: string) => WRITERS.find((w) => w.type === type)
