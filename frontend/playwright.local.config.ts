import base from './playwright.config'
const exe = { launchOptions: { executablePath: '/usr/bin/google-chrome' } }
export default {
  ...base,
  projects: (base.projects ?? []).filter((p) => p.name === 'setup' || p.name === 'chromium').map((p) => ({ ...p, use: { ...(p.use ?? {}), ...exe } })),
}
