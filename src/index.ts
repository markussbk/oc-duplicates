import { defineWebApplication, Extension, AppMenuItemExtension, AppNavigationItem } from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import '@opencloud-eu/extension-sdk/tailwind.css'
import { RouteRecordRaw } from 'vue-router'
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'

export default defineWebApplication({
  setup() {
    const { $gettext } = useGettext()

    const appInfo = {
      id: 'oc-duplicates',
      name: $gettext('Duplicate Files'),
      icon: 'file-copy',
      color: '#5b21b6'
    }

    const routes: RouteRecordRaw[] = [
      {
        path: '/',
        redirect: `/${appInfo.id}/duplicates`
      },
      {
        path: '/duplicates',
        name: 'duplicates',
        component: () => import('./views/DuplicatesView.vue'),
        meta: {
          authContext: 'user',
          title: $gettext('Duplicate Files')
        }
      }
    ]

    const navItems: AppNavigationItem[] = []

    const extensions = computed<Extension[]>(() => {
      const menuItems: AppMenuItemExtension[] = [
        {
          id: `app.${appInfo.id}.menuItem`,
          type: 'appMenuItem',
          label: () => appInfo.name,
          color: appInfo.color,
          icon: appInfo.icon,
          path: urlJoin(appInfo.id)
        }
      ]
      return [...menuItems]
    })

    return {
      appInfo,
      routes,
      navItems,
      extensions
    }
  }
})
