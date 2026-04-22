<script setup lang="ts">
import { watch } from 'vue'
import { useEditor, EditorContent } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import { isDescriptionHtmlEffectivelyEmpty } from '@/lib/descriptionHtml'

const props = withDefaults(
  defineProps<{
    modelValue: string
    /** When set, editor root gets data-* for tasks table keyboard grid */
    dataRow?: number
    dataCol?: number
    warn?: boolean
    /** Larger editing area (e.g. dialog) */
    comfortable?: boolean
  }>(),
  { comfortable: false },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

function initialContent(html: string): string {
  const t = (html ?? '').trim()
  if (!t) return '<p></p>'
  return html
}

function buildEditorAttributes(): Record<string, string> {
  const cls = props.comfortable
    ? 'task-desc-prose min-h-[12rem] max-h-[min(24rem,50vh)] overflow-y-auto px-2 py-2 text-sm leading-relaxed text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/30'
    : 'task-desc-prose min-h-[4.5rem] max-h-40 overflow-y-auto px-2 py-1.5 text-xs leading-snug text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/30'
  const a: Record<string, string> = { class: cls }
  if (props.dataRow !== undefined) a['data-row'] = String(props.dataRow)
  if (props.dataCol !== undefined) a['data-col'] = String(props.dataCol)
  if (props.dataRow !== undefined) a.tabindex = '0'
  return a
}

const editor = useEditor({
  extensions: [
    StarterKit.configure({
      heading: false,
      strike: false,
      code: false,
      codeBlock: false,
      blockquote: false,
      horizontalRule: false,
    }),
    Underline,
  ],
  content: initialContent(props.modelValue),
  editorProps: {
    attributes: buildEditorAttributes(),
  },
  onUpdate: ({ editor: ed }) => {
    emit('update:modelValue', ed.getHTML())
  },
})

watch(
  () => props.modelValue,
  (html) => {
    const ed = editor.value
    if (!ed) return
    const incoming = (html ?? '').trim()
    const current = ed.getHTML().trim()
    const sameEmpty =
      isDescriptionHtmlEffectivelyEmpty(incoming) &&
      isDescriptionHtmlEffectivelyEmpty(current)
    if (sameEmpty || incoming === current) return
    ed.commands.setContent(initialContent(html ?? ''), { emitUpdate: false })
  },
)

</script>

<template>
  <div
    class="task-desc-editor w-full min-w-[12rem] rounded-lg border border-slate-200 bg-slate-50/90 shadow-sm focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-400/20"
    :class="{ 'ring-1 ring-health-red/40 border-health-red/50': warn }"
  >
    <template v-if="editor">
      <div
        class="flex flex-wrap items-center gap-0.5 border-b border-slate-200/80 bg-white/90 px-1 py-0.5"
        @mousedown.prevent
      >
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          :class="editor.isActive('bold') ? 'bg-indigo-100 text-indigo-900' : ''"
          title="Bold"
          @click="editor.chain().focus().toggleBold().run()"
        >
          B
        </button>
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs italic text-slate-700 hover:bg-slate-100"
          :class="editor.isActive('italic') ? 'bg-indigo-100 text-indigo-900' : ''"
          title="Italic"
          @click="editor.chain().focus().toggleItalic().run()"
        >
          I
        </button>
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs text-slate-700 underline hover:bg-slate-100"
          :class="editor.isActive('underline') ? 'bg-indigo-100 text-indigo-900' : ''"
          title="Underline"
          @click="editor.chain().focus().toggleUnderline().run()"
        >
          U
        </button>
        <span class="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true" />
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs text-slate-700 hover:bg-slate-100"
          :class="editor.isActive('bulletList') ? 'bg-indigo-100 text-indigo-900' : ''"
          title="Bullet list"
          @click="editor.chain().focus().toggleBulletList().run()"
        >
          •
        </button>
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs tabular-nums text-slate-700 hover:bg-slate-100"
          :class="editor.isActive('orderedList') ? 'bg-indigo-100 text-indigo-900' : ''"
          title="Numbered list"
          @click="editor.chain().focus().toggleOrderedList().run()"
        >
          1.
        </button>
      </div>
      <editor-content :editor="editor" />
    </template>
  </div>
</template>

<style scoped>
.task-desc-editor :deep(.task-desc-prose p) {
  margin: 0.2em 0;
}
.task-desc-editor :deep(.task-desc-prose p:first-child) {
  margin-top: 0;
}
.task-desc-editor :deep(.task-desc-prose p:last-child) {
  margin-bottom: 0;
}
.task-desc-editor :deep(.task-desc-prose ul) {
  margin: 0.2em 0;
  padding-left: 1.25rem;
  list-style-type: disc;
}
.task-desc-editor :deep(.task-desc-prose ol) {
  margin: 0.2em 0;
  padding-left: 1.35rem;
  list-style-type: decimal;
}
.task-desc-editor :deep(.task-desc-prose li) {
  margin: 0.1em 0;
}
.task-desc-editor :deep(.task-desc-prose strong) {
  font-weight: 600;
}
.task-desc-editor :deep(.task-desc-prose em) {
  font-style: italic;
}
.task-desc-editor :deep(.task-desc-prose u) {
  text-decoration: underline;
}
</style>
