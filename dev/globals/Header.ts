import type { GlobalConfig } from 'payload'

const serverURL = process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:3000'

export const Header: GlobalConfig = {
  slug: 'header',
  // Unlike its humanized slug: the page names the global's regions by this label
  label: { en: 'Site header', pl: 'Nagłówek strony' },
  admin: {
    livePreview: {
      url: () => `${serverURL}/client-mode/home`,
    },
  },
  fields: [
    {
      name: 'navItems',
      type: 'array',
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'url', type: 'text', required: true },
      ],
    },
  ],
}
