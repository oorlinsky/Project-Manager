<script setup lang="ts">
import { ref } from 'vue'
import { useProjectStore } from '@/stores/project'
import NewProjectDialog from '@/components/NewProjectDialog.vue'

const store = useProjectStore()
const newProjectOpen = ref(false)
const newPersonName = ref('')

function onNewProjectConfirm(name: string) {
  store.newLocalProject(name)
}

function submitAddPerson() {
  store.addPerson(newPersonName.value)
  newPersonName.value = ''
}

function removePersonTitle(personId: string): string {
  if (store.personHasTaskAssignments(personId)) {
    return 'This person is assigned to a task (owner or supporter). Change assignments in the table first.'
  }
  return 'Remove from project'
}

function tryRemovePerson(personId: string) {
  const err = store.removePerson(personId)
  if (err) window.alert(err)
}
</script>

<template>
  <div class="mx-auto max-w-2xl min-h-0 flex-1 space-y-6 overflow-y-auto p-8">
    <NewProjectDialog v-model:open="newProjectOpen" @confirm="onNewProjectConfirm" />
    <h2 class="text-2xl font-semibold text-foreground">Welcome</h2>
    <p class="text-muted leading-relaxed">
      Local-first project manager: tasks, buckets, dependencies, Gantt, board, and project
      configuration. Data lives in <code class="text-sm bg-surface-muted px-1 rounded">project.json</code> inside a
      folder you choose.
    </p>
    <div class="flex flex-wrap gap-3">
      <button
        type="button"
        class="px-4 py-2 rounded-md bg-accent text-white font-medium hover:opacity-90"
        @click="newProjectOpen = true"
      >
        New project
      </button>
      <button
        type="button"
        class="px-4 py-2 rounded-md border border-border bg-surface-card font-medium hover:bg-surface-muted"
        @click="store.openDirectoryAndLoad()"
      >
        Open project folder
      </button>
    </div>
    <p v-if="!store.doc" class="text-sm text-muted">No project loaded yet.</p>
    <p v-else class="text-sm text-muted">
      Loaded: <strong class="text-foreground">{{ store.doc.project.name }}</strong> — use the nav
      above to edit the table, board, or Gantt.
    </p>
    <div v-if="store.doc" class="space-y-3 border-t border-border pt-6">
      <h3 class="text-sm font-semibold text-foreground">People</h3>
      <div class="flex flex-wrap items-end gap-2">
        <label class="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs text-muted">
          <span>Name</span>
          <input
            v-model="newPersonName"
            type="text"
            autocomplete="name"
            class="rounded-md border border-border bg-surface-card px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            placeholder="e.g. Alex Chen"
            @keydown.enter.prevent="submitAddPerson"
          />
        </label>
        <button
          type="button"
          class="rounded-md border border-border bg-surface-card px-3 py-2 text-sm font-medium hover:bg-surface-muted"
          @click="submitAddPerson"
        >
          Add person
        </button>
      </div>
      <ul
        v-if="store.doc.people.length"
        class="divide-y divide-border overflow-hidden rounded-md border border-border"
      >
        <li
          v-for="p in store.doc.people"
          :key="p.id"
          class="flex items-center justify-between gap-3 bg-surface-card px-3 py-2 text-sm"
        >
          <input
            type="text"
            :value="p.name"
            :aria-label="`Person name, ${p.id}`"
            autocomplete="name"
            class="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1.5 text-sm text-foreground outline-none hover:border-border focus:border-border focus:bg-surface-muted/40 focus-visible:ring-2 focus-visible:ring-accent/30"
            @input="
              (e) =>
                store.patch((d) => {
                  const person = d.people.find((x) => x.id === p.id)
                  if (person) person.name = (e.target as HTMLInputElement).value
                })
            "
          />
          <button
            type="button"
            class="shrink-0 rounded border border-border px-2 py-1 text-xs hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-45"
            :disabled="store.personHasTaskAssignments(p.id)"
            :title="removePersonTitle(p.id)"
            @click="tryRemovePerson(p.id)"
          >
            Remove
          </button>
        </li>
      </ul>
      <p v-else class="text-xs text-muted">No people yet. Enter a name and click Add person.</p>
    </div>
  </div>
</template>
