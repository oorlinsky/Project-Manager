import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('@/views/HomeView.vue'),
    },
    {
      path: '/table',
      name: 'table',
      component: () => import('@/views/TasksTableView.vue'),
    },
    {
      path: '/board',
      name: 'board',
      component: () => import('@/views/BoardView.vue'),
    },
    {
      path: '/gantt',
      name: 'gantt',
      component: () => import('@/views/GanttView.vue'),
    },
    {
      path: '/configuration',
      name: 'configuration',
      component: () => import('@/views/ReportsView.vue'),
    },
    {
      path: '/reports',
      redirect: '/configuration',
    },
    {
      path: '/insights',
      name: 'insights',
      component: () => import('@/views/InsightsView.vue'),
    },
  ],
})

export default router
