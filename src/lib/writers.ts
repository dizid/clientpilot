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
  {
    type: 'case_study',
    icon: 'fa-solid fa-trophy',
    label: 'Case study',
    shortLabel: 'Case study',
    title: 'Case study',
    blurb: 'Turn a finished project into a one-page case study and a short LinkedIn version.',
    button: 'Write my case study',
    note: 'Only your own results are used. Ask your client before you name them.',
    fields: [
      { key: 'project', label: 'The project', kind: 'textarea', placeholder: 'What was it, and what did you do?', min: 10, max: 1000 },
      { key: 'client_type', label: 'Type of client', kind: 'text', placeholder: 'e.g. a local bakery', min: 2, max: 100 },
      { key: 'result', label: 'The result, in your own words', kind: 'textarea', placeholder: 'What got better for them?', min: 10, max: 1000, rows: 3 },
    ],
  },
  {
    type: 'payment_reminders',
    icon: 'fa-solid fa-bell',
    label: 'Payment reminders',
    shortLabel: 'Reminders',
    title: 'Payment reminders',
    blurb: 'Get 3 polite reminders for an unpaid invoice: friendly, firm and last.',
    button: 'Write my reminders',
    note: 'Nothing is sent for you. Check each one before you send it. This is not legal advice. A rewrite sends that reminder to our AI.',
    fields: [
      { key: 'client_name', label: 'Client name', kind: 'text', max: 100 },
      { key: 'invoice_number', label: 'Invoice number', kind: 'text', max: 60 },
      { key: 'amount', label: 'Amount, with currency', kind: 'text', placeholder: 'e.g. € 1.250,00', max: 40 },
      { key: 'due_date', label: 'Due date', kind: 'date' },
      { key: 'language', label: 'Language', kind: 'select', options: [{ value: 'en', label: 'English' }, { value: 'nl', label: 'Nederlands' }] },
    ],
  },
]

export const getWriter = (type: string) => WRITERS.find((w) => w.type === type)
